import { createHmac, randomUUID } from "node:crypto";

import { migrateDishNames } from "../../scripts/migrate-dish-names";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { createDatabase } from "@/server/db/client";
import { checkRequestRateLimit } from "@/server/rate-limit/request-rate-limit";
import { deleteExpiredRequestRateLimits } from "@/server/rate-limit/store";

import { applyLegacyMigrations } from "./migration-fixture";

const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const admin = new Pool({ connectionString: adminUrl });
const databaseName = `foodle_rate_limit_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(databaseUrl.toString());
const secondApplicationName = "foodle-rate-limit-second-pool";
const second = createDatabase(databaseUrl.toString(), { application_name: secondApplicationName });

const edgeSecret = "isolated-request-limit-integration-edge-secret";
const rateLimitKey = "isolated-request-limit-integration-storage-key";
const ip = "192.0.2.14";
const scope = "admin-login";
const incoming = new Headers({ "X-Foodle-Edge-Auth": edgeSecret, "CF-Connecting-IP": ip });
let databaseCreated = false;
let original: Awaited<ReturnType<typeof legacyRecords>>;

beforeAll(async () => {
  await admin.query(`create database "${databaseName}"`);
  databaseCreated = true;
  await applyLegacyMigrations(db, 27);
  original = await seedLegacyRecords();
  await migrateDishNames(databaseUrl.toString(), { apply: true });
});

beforeEach(async () => {
  await pool.query("truncate request_rate_limits");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FOODLE_TRUSTED_EDGE_SECRET", edgeSecret);
  vi.stubEnv("FOODLE_RATE_LIMIT_SECRET", rateLimitKey);
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  await Promise.all([pool.end(), second.pool.end()]);
  try {
    if (databaseCreated) await admin.query(`drop database "${databaseName}"`);
  } finally {
    await admin.end();
  }
});

async function legacyRecords() {
  return (await pool.query(`
    select
      (select to_jsonb(a) from admin_login_limits a where scope = 'operator') as login,
      (select to_jsonb(s) from admin_sessions s where expires_at > now()) as admin_session,
      (select to_jsonb(s) from game_sessions s where completed and success) as play,
      (select to_jsonb(e) from leaderboard_entries e join game_sessions s on s.id = e.session_id) as ranking
  `)).rows;
}

async function seedLegacyRecords() {
  await pool.query(`
    insert into admin_login_limits values ('operator', 4, now() + interval '10 minutes');
    insert into admin_sessions values (gen_random_uuid(), now() + interval '2 hours');

    with puzzle as (
      insert into daily_puzzles
        (puzzle_date, status, target_image_url, public_data, answer_recipe, internal_menu_name, generation_prompt, generation_seed)
        values ('2026-01-12', 'published', '/fixture.svg', '{}', '{"title":"소고기 비빔밥"}', 'fixture-beef-bibimbap', 'fixture', 1)
        returning id
    ), play as (
      insert into game_sessions (puzzle_id, token_hash, attempt_count, completed, success, stars)
        select id, 'legacy-token-hash', 1, true, true, 3 from puzzle
        returning id
    )
    insert into leaderboard_entries (session_id, nickname) select id, 'Legacy entry' from play;
  `);
  return legacyRecords();
}

it("adds the counter table while preserving records and the old login write path", async () => {
  expect(original).toEqual([{
    login: expect.objectContaining({ scope: "operator", attempts: 4 }),
    admin_session: expect.objectContaining({ id: expect.any(String) }),
    play: expect.objectContaining({ stars: 3 }),
    ranking: expect.objectContaining({ nickname: "Legacy entry" }),
  }]);
  expect(await legacyRecords()).toEqual(original);
  expect((await pool.query("select * from request_rate_limits")).rows).toEqual([]);

  const { rows } = await pool.query(`
    insert into admin_login_limits (scope, attempts, resets_at)
    values ('operator', 1, now() + interval '15 minutes')
    on conflict (scope) do update
    set attempts = case when admin_login_limits.resets_at <= now() then 1 else admin_login_limits.attempts + 1 end,
      resets_at = case when admin_login_limits.resets_at <= now() then excluded.resets_at else admin_login_limits.resets_at end
    where admin_login_limits.resets_at <= now() or admin_login_limits.attempts < 10
    returning attempts
  `);
  expect(rows).toEqual([{ attempts: 5 }]);
  expect((await legacyRecords())[0].login.resets_at).toBe(original[0].login.resets_at);
});

it("limits the aggregate across two pools, preserving the fixed expiry and isolating scopes", async () => {
  const results = await Promise.all(Array.from({ length: 24 }, (_, i) =>
    checkRequestRateLimit(i % 2 === 0 ? db : second.db, incoming, scope),
  ));
  expect(results.filter(({ status }) => status === "allowed")).toHaveLength(10);
  expect(results.filter(({ status }) => status === "limited")).toHaveLength(14);
  expect(await checkRequestRateLimit(db, incoming, "leaderboard-submit")).toEqual({ status: "allowed" });

  const { rows: [window] } = await pool.query(`
    update request_rate_limits set expires_at = clock_timestamp() + interval '55.5 seconds'
    where scope = 'admin-login' returning expires_at::text
  `);
  const retryAtDbClock = async () => Number((await pool.query(`
    select ceil(extract(epoch from expires_at - clock_timestamp())) as seconds
    from request_rate_limits where scope = 'admin-login'
  `)).rows[0].seconds);
  const upper = await retryAtDbClock();
  const denied = await checkRequestRateLimit(second.db, incoming, scope);
  const lower = await retryAtDbClock();
  expect(denied.status).toBe("limited");
  if (denied.status !== "limited") throw new Error("Expected a rate-limit response");
  expect(denied.retryAfter).toBeGreaterThanOrEqual(lower);
  expect(denied.retryAfter).toBeLessThanOrEqual(upper);

  const { rows } = await pool.query(`
    select scope, client_key, attempts, expires_at::text from request_rate_limits order by scope
  `);
  const expectedKey = (use: string) => createHmac("sha256", rateLimitKey).update(`${use}\0${ip}`).digest("hex");
  expect(rows).toEqual([
    { scope, client_key: expectedKey(scope), attempts: 10, expires_at: window.expires_at },
    { scope: "leaderboard-submit", client_key: expectedKey("leaderboard-submit"), attempts: 1, expires_at: expect.any(String) },
  ]);
  expect(rows[0].client_key).not.toBe(rows[1].client_key);
  for (const value of [ip, edgeSecret, rateLimitKey]) expect(JSON.stringify(rows)).not.toContain(value);
});

async function waitForLock(statement: string) {
  await vi.waitFor(async () => {
    const result = await pool.query(`
      select 1 from pg_stat_activity
      where application_name = $1 and wait_event_type = 'Lock' and query like $2
    `, [secondApplicationName, statement + "%"]);
    expect(result.rowCount).toBe(1);
  }, { timeout: 3_000 });
}

it("uses the DB clock after a competing row lock reaches the expiry boundary", async () => {
  expect(await checkRequestRateLimit(db, incoming, scope)).toEqual({ status: "allowed" });
  await pool.query(`
    update request_rate_limits set attempts = 10, expires_at = clock_timestamp() + interval '1.5 seconds'
    where scope = 'admin-login'
  `);
  const locking = await pool.connect();
  let admission: ReturnType<typeof checkRequestRateLimit> | undefined;
  try {
    await locking.query("begin");
    await locking.query("select 1 from request_rate_limits where scope = 'admin-login' for update");
    admission = checkRequestRateLimit(second.db, incoming, scope);
    await waitForLock('insert into "request_rate_limits"');
    const { rows: [old] } = await locking.query(`
      select expires_at > clock_timestamp() as still_valid from request_rate_limits where scope = 'admin-login'
    `);
    expect(old.still_valid).toBe(true);
    await locking.query(`
      select pg_sleep(greatest(0, extract(epoch from expires_at - clock_timestamp())))
      from request_rate_limits where scope = 'admin-login'
    `);
    await locking.query("commit");
    expect(await admission).toEqual({ status: "allowed" });
  } finally {
    await locking.query("rollback");
    locking.release();
    await admission;
  }

  const { rows } = await pool.query(`
    select attempts, extract(epoch from expires_at - clock_timestamp()) between 895 and 900 as full_window
    from request_rate_limits where scope = 'admin-login'
  `);
  expect(rows).toEqual([{ attempts: 1, full_window: true }]);
});

it("cleans expired rows while preserving an expiry renewed under lock", async () => {
  expect(await checkRequestRateLimit(db, incoming, scope)).toEqual({ status: "allowed" });
  expect(await checkRequestRateLimit(db, incoming, "leaderboard-submit")).toEqual({ status: "allowed" });
  await pool.query("update request_rate_limits set expires_at = clock_timestamp() - interval '1 minute'");
  const locking = await pool.connect();
  let cleanup: Promise<void> | undefined;
  try {
    await locking.query("begin");
    await locking.query(`
      update request_rate_limits set expires_at = clock_timestamp() + interval '15 minutes'
      where scope = 'admin-login'
    `);
    cleanup = deleteExpiredRequestRateLimits(second.db);
    await waitForLock('delete from "request_rate_limits"');
    await locking.query("commit");
    await cleanup;
  } finally {
    await locking.query("rollback");
    locking.release();
    await cleanup;
  }

  const { rows } = await pool.query("select scope, expires_at > clock_timestamp() as active from request_rate_limits");
  expect(rows).toEqual([{ scope, active: true }]);
  expect(await checkRequestRateLimit(db, incoming, "leaderboard-submit")).toEqual({ status: "allowed" });
});
