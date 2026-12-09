import { createHash, randomUUID } from "node:crypto";

import { migrateDishNames } from "../../scripts/migrate-dish-names";
import { migrateDatabase } from "../../scripts/migrate";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DAILY_LEADERBOARD_LIMIT } from "@/entities/puzzle/model/leaderboard";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import type { CookSelection } from "@/entities/puzzle/model/contracts";
import { createDatabase } from "@/server/db/client";
import { composeFoodTagPrompt } from "@/server/generation/food-tag-prompt";
import { DEFAULT_LEESFIELD_ASSET_HOST, DEFAULT_LEESFIELD_MODEL } from "@/server/generation/image-profile";
import { handleGetLeaderboard, handleRegisterLeaderboard } from "@/server/leaderboard/leaderboard-http";
import { handleCookRequest, handleCookStatus } from "@/server/play/cook-http";
import { hashSessionToken, SESSION_COOKIE_NAME } from "@/server/session";
import { fixtureGenerationOutput, fixtureOptionPrompts, fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";
import { applyLegacyMigrations } from "./migration-fixture";

const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const admin = new Pool({ connectionString: adminUrl });
const databaseName = `foodle_leaderboard_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(databaseUrl.toString());
const beforeMidnight = new Date("2026-01-12T14:59:59.999Z");
const afterMidnight = new Date("2026-01-12T15:00:00.000Z");
const oldDay = new Date("2026-01-11T14:00:00.000Z");
const emptyDay = new Date("2026-01-14T00:00:00.000Z");
const crowdedDay = new Date("2026-01-15T00:00:00.000Z");
const rankingDay = new Date("2026-01-16T14:00:00.000Z");
const endpoint = "http://foodle.test/api/leaderboard";
const cookEndpoint = "http://foodle.test/api/cook";
const edgeSecret = "isolated-leaderboard-integration-edge-secret";
const rateLimitKey = "isolated-leaderboard-integration-storage-key";
const clientIp = "192.0.2.10";
const otherIp = "192.0.2.11";
const correctSelections = fixtureRecipe.slots.map(({ slotId, optionId }) => ({ slotId, optionId }));
const wrongSelections = correctSelections.map((selection) =>
  selection.slotId === "base" ? { ...selection, optionId: "noodle" } : selection,
);

type SessionFixture = Awaited<ReturnType<typeof addSession>>;

let databaseCreated = false;
let currentPuzzle: string;
let draftPuzzle: string;
let oldPuzzle: string;
let crowdedPuzzle: string;
let rankingPuzzle: string;
let first: SessionFixture;
let second: SessionFixture;
let third: SessionFixture;
let fourth: SessionFixture;
let failed: SessionFixture;
let ongoing: SessionFixture;
let generationError: SessionFixture;
let yesterday: SessionFixture;
let draft: SessionFixture;

async function addSession(
  puzzleId: string, attempts: number, completed: boolean, success: boolean, updatedAt = beforeMidnight,
) {
  const token = randomUUID();
  const tokenHash = hashSessionToken(token);
  const { rows: [session] } = await pool.query<{ id: string }>(`
    insert into game_sessions (puzzle_id, token_hash, attempt_count, completed, success, stars, updated_at)
    values ($1, $2, $3, $4, $5, $6, $7) returning id
  `, [puzzleId, tokenHash, attempts, completed, success, completed ? (success ? 4 - attempts : 0) : null, updatedAt]);
  return { id: session.id, tokenHash, cookie: `${SESSION_COOKIE_NAME}=${token}` };
}

function read(now: Date, cookie?: string) {
  return handleGetLeaderboard(new Request(endpoint, { headers: cookie ? { cookie } : {} }), db, now);
}

function edgeHeaders(ip = clientIp) {
  return { "X-Foodle-Edge-Auth": edgeSecret, "CF-Connecting-IP": ip };
}

function registrationRequest(body: string, cookie?: string, headers: Record<string, string> = edgeHeaders()) {
  return new Request(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers, ...(cookie ? { cookie } : {}) },
    body,
  });
}

function register(now: Date, body: unknown, cookie?: string, ip = clientIp) {
  return handleRegisterLeaderboard(registrationRequest(JSON.stringify(body), cookie, edgeHeaders(ip)), db, now);
}

function cook(session: SessionFixture, submissionId: string, now: Date, selections: CookSelection[] = correctSelections) {
  return handleCookRequest(new Request(cookEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: session.cookie },
    body: JSON.stringify({ puzzleId: rankingPuzzle, submissionId, selections, submittedAt: "2000-01-01T00:00:00Z" }),
  }), db, now);
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code } });
}

async function legacyState() {
  return (await pool.query(`
    select
      (select jsonb_agg(to_jsonb(p) - 'combination_prompt_version' - 'combination_prompts'
        - 'blueprint_version' - 'blueprint' - 'image_mode' - 'menu_name' - 'menu_name_en'
        - 'ingredient_catalog_version' order by p.id)
        from daily_puzzles p) as puzzles,
      (select jsonb_agg(to_jsonb(s) - 'play_mode' order by s.id) from game_sessions s) as sessions,
      (select jsonb_agg(to_jsonb(c) - 'submitted_at' order by c.id) from pending_cooks c) as pending,
      (select jsonb_agg(to_jsonb(a) - 'submitted_at' order by a.id) from cook_attempts a) as attempts,
      (select jsonb_agg(to_jsonb(e) order by e.session_id) from leaderboard_entries e) as registrations
  `)).rows;
}

async function insertLegacyPuzzle(date: string, status = "published") {
  const prompt = composeFoodTagPrompt(fixturePublicData.slots, fixtureRecipe.slots, fixtureOptionPrompts);
  const { rows: [puzzle] } = await pool.query<{ id: string }>(`
    insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe, internal_menu_name,
      generation_prompt, generation_seed, generation_model, generation_output, option_prompts)
    values ($1, $2, '/fixture-target.svg', $3, $4, 'fixture-beef-bibimbap', $5, 20261128, $6, $7, $8)
    returning id
  `, [date, status, fixturePublicData, fixtureRecipe, prompt, DEFAULT_LEESFIELD_MODEL,
    fixtureGenerationOutput, fixtureOptionPrompts]);
  return puzzle.id;
}

beforeAll(async () => {
  await admin.query(`create database "${databaseName}"`);
  databaseCreated = true;
  await applyLegacyMigrations(db, 11);
  currentPuzzle = await insertLegacyPuzzle("2026-01-12");
  oldPuzzle = await insertLegacyPuzzle("2026-01-11");
  draftPuzzle = await insertLegacyPuzzle("2026-01-13", "draft");
  await insertLegacyPuzzle("2026-01-14");
  crowdedPuzzle = await insertLegacyPuzzle("2026-01-15");
  rankingPuzzle = await insertLegacyPuzzle("2026-01-16");

  first = await addSession(currentPuzzle, 1, true, true);
  second = await addSession(currentPuzzle, 1, true, true);
  third = await addSession(currentPuzzle, 2, true, true);
  fourth = await addSession(currentPuzzle, 3, true, true);
  failed = await addSession(currentPuzzle, 3, true, false);
  ongoing = await addSession(currentPuzzle, 1, false, false);
  generationError = await addSession(currentPuzzle, 0, false, false);
  yesterday = await addSession(oldPuzzle, 2, true, true, new Date("2026-01-11T00:00:00Z"));
  const sessionOnly = await addSession(oldPuzzle, 2, true, true, new Date("2026-01-11T02:00:00Z"));
  draft = await addSession(draftPuzzle, 1, true, true);

  await pool.query(`
    insert into cook_attempts (session_id, client_submission_id, attempt_number, selections, result, created_at)
    values ($1, $2, 1, $3, '{"success":false}', '2026-01-11T01:00:00Z'),
      ($1, $4, 2, $5, '{"success":true}', '2026-01-11T03:00:00Z')
  `, [yesterday.id, randomUUID(), JSON.stringify(wrongSelections), randomUUID(), JSON.stringify(correctSelections)]);
  await pool.query(`
    insert into leaderboard_entries (session_id, nickname, registered_at)
    values ($1, 'Legacy attempt', '2026-01-11T04:00:00Z'),
      ($2, 'Legacy session', '2026-01-11T05:00:00Z')
  `, [yesterday.id, sessionOnly.id]);

  // An errored generation leaves a pending_cooks record without completing the session.
  const generationId = randomUUID();
  const { rows: [cache] } = await pool.query<{ id: string }>(`
    insert into image_cache (puzzle_id, combo_key, generation_id, status, deadline_at, next_check_at)
    values ($1, 'failed-generation', $2, 'failed', now(), now()) returning id
  `, [currentPuzzle, generationId]);
  await pool.query(`
    insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id, failed)
    values ($1, $2, '[]', $3, $4, true)
  `, [generationError.id, randomUUID(), cache.id, generationId]);

  const original = await legacyState();
  await migrateDishNames(databaseUrl.toString(), { apply: true });
  await migrateDatabase(databaseUrl.toString());
  expect(await legacyState()).toEqual(original);
  expect((await pool.query("select distinct play_mode from game_sessions")).rows).toEqual([{ play_mode: "daily" }]);
  const { rows: converted } = await pool.query(`
    select id from daily_puzzles
    where combination_prompt_version is not null or combination_prompts is not null
      or blueprint_version is not null or blueprint is not null or image_mode is not null
      or ingredient_catalog_version is not null
  `);
  expect(converted).toEqual([]);
  const { rows: [legacyTimestamps] } = await pool.query(`
    select (select array_agg(submitted_at) from cook_attempts) as attempts,
      (select array_agg(submitted_at) from pending_cooks) as pending
  `);
  expect(legacyTimestamps).toEqual({ attempts: [null, null], pending: [null] });
});

beforeEach(async () => {
  await pool.query("truncate request_rate_limits");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FOODLE_TRUSTED_EDGE_SECRET", edgeSecret);
  vi.stubEnv("FOODLE_RATE_LIMIT_SECRET", rateLimitKey);
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  try {
    await pool.end();
    // PostgreSQL can finish closing idle sockets just after Pool.end() resolves.
    // Ordinary DROP waits for disconnects without terminating a live client.
    if (databaseCreated) await admin.query(`drop database "${databaseName}"`);
  } finally {
    await admin.end();
  }
});

describe("daily leaderboard against PostgreSQL", () => {
  it("rejects an obsolete leaderboard scope after the browser cookie changes", async () => {
    const firstRead = await read(beforeMidnight, first.cookie);
    const secondRead = await read(beforeMidnight, second.cookie);
    const scope = firstRead.headers.get(PLAY_SCOPE_HEADER);
    expect(scope).toBeTruthy();
    expect(secondRead.headers.get(PLAY_SCOPE_HEADER)).not.toBe(scope);
    const staleRead = new Request(endpoint, { headers: { Cookie: second.cookie, [PLAY_SCOPE_HEADER]: scope! } });
    await expectError(await handleGetLeaderboard(staleRead, db, beforeMidnight), 401, "SESSION_REQUIRED");
    const staleRegistration = registrationRequest(
      JSON.stringify({ puzzleId: currentPuzzle, nickname: "Stale" }), second.cookie,
      { ...edgeHeaders(), [PLAY_SCOPE_HEADER]: scope! },
    );
    await expectError(await handleRegisterLeaderboard(staleRegistration, db, beforeMidnight), 401, "SESSION_REQUIRED");
    expect((await pool.query("select 1 from leaderboard_entries where session_id = $1", [second.id])).rows).toEqual([]);
  });

  it("counts completed sessions whether or not they opt in, and represents an empty day", async () => {
    const response = await read(beforeMidnight, first.cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      date: "2026-01-12",
      stats: {
        completed: 5, successRate: 80,
        distribution: { firstTry: 2, secondTry: 1, thirdTry: 1, failed: 1 },
      },
      registeredCount: 0, entries: [], myEntry: null,
    });
    const empty = await read(emptyDay, first.cookie);
    expect(await empty.json()).toEqual({
      date: "2026-01-14",
      stats: {
        completed: 0, successRate: null,
        distribution: { firstTry: 0, secondTry: 0, thirdTry: 0, failed: 0 },
      },
      registeredCount: 0, entries: [], myEntry: null,
    });
  });

  it("rejects forged fields, invalid names, ineligible sessions and dates outside the current KST puzzle", async () => {
    const payload = { puzzleId: currentPuzzle, nickname: "푸들 #42" };
    for (const invalid of [
      { ...payload, nickname: "   " },
      { ...payload, nickname: "<img src=x>" },
      { ...payload, nickname: "앞\u202e뒤" },
      { ...payload, nickname: "b".repeat(21) },
      { ...payload, puzzleId: "invalid" },
      { ...payload, attempts: 1, stars: 3, sessionId: first.id },
      { ...payload, submittedAt: "2000-01-01T00:00:00Z", registeredAt: "2000-01-01T00:00:00Z" },
    ]) {
      await expectError(await register(beforeMidnight, invalid, first.cookie), 400, "INVALID_REGISTRATION");
    }
    await expectError(await register(beforeMidnight, payload), 401, "SESSION_REQUIRED");
    for (const cookie of [failed.cookie, ongoing.cookie, generationError.cookie, yesterday.cookie, `${SESSION_COOKIE_NAME}=${randomUUID()}`]) {
      await expectError(await register(beforeMidnight, payload, cookie, otherIp), 403, "REGISTRATION_INELIGIBLE");
    }
    await expectError(await register(beforeMidnight, { ...payload, puzzleId: oldPuzzle }, yesterday.cookie, otherIp), 409, "REGISTRATION_CLOSED");
    await expectError(await register(afterMidnight, payload, first.cookie, otherIp), 409, "REGISTRATION_CLOSED");
    await expectError(await read(afterMidnight, draft.cookie), 404, "PUZZLE_UNAVAILABLE");
    await expectError(await register(afterMidnight, { ...payload, puzzleId: draftPuzzle }, draft.cookie, otherIp), 409, "REGISTRATION_CLOSED");
    expect((await (await read(beforeMidnight)).json()).registeredCount).toBe(0);
  });

  it("rejects untrusted requests and unavailable admission before reading JSON or writing ranks", async () => {
    const payload = JSON.stringify({ puzzleId: currentPuzzle, nickname: "Chef" });
    const untrustedHeaders: Record<string, string>[] = [
      { "CF-Connecting-IP": clientIp },
      { ...edgeHeaders(), "X-Foodle-Edge-Auth": "forged" },
      { "X-Foodle-Edge-Auth": edgeSecret, "X-Forwarded-For": clientIp },
      edgeHeaders(`${clientIp}, ${otherIp}`),
    ];
    for (const headers of untrustedHeaders) {
      const request = registrationRequest(payload, first.cookie, headers);
      await expectError(await handleRegisterLeaderboard(request, db, beforeMidnight), 403, "REGISTRATION_EDGE_FORBIDDEN");
      expect(request.bodyUsed).toBe(false);
    }

    for (const [key, value] of [
      ["FOODLE_TRUSTED_EDGE_SECRET", edgeSecret],
      ["FOODLE_RATE_LIMIT_SECRET", rateLimitKey],
    ]) {
      vi.stubEnv(key, "");
      const request = registrationRequest(payload, first.cookie);
      await expectError(await handleRegisterLeaderboard(request, db, beforeMidnight), 503, "LEADERBOARD_UNAVAILABLE");
      expect(request.bodyUsed).toBe(false);
      vi.stubEnv(key, value);
    }

    await pool.query("alter table request_rate_limits rename to unavailable_request_rate_limits");
    try {
      const request = registrationRequest(payload, first.cookie);
      await expectError(await handleRegisterLeaderboard(request, db, beforeMidnight), 503, "LEADERBOARD_UNAVAILABLE");
      expect(request.bodyUsed).toBe(false);
      const response = await read(beforeMidnight, first.cookie);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ registeredCount: 0, myEntry: null });
    } finally {
      await pool.query("alter table unavailable_request_rate_limits rename to request_rate_limits");
    }

    expect((await pool.query("select 1 from request_rate_limits")).rows).toEqual([]);
    expect((await pool.query("select 1 from leaderboard_entries where session_id = $1", [first.id])).rows).toEqual([]);
  });

  it("fails closed when the admission table remains locked", async () => {
    const blocker = await pool.connect();
    try {
      await blocker.query("begin");
      await blocker.query("lock table request_rate_limits in exclusive mode");

      const payload = JSON.stringify({ puzzleId: currentPuzzle, nickname: "Chef" });
      const request = registrationRequest(payload, first.cookie);
      await expectError(await handleRegisterLeaderboard(request, db, beforeMidnight), 503, "LEADERBOARD_UNAVAILABLE");
      expect(request.bodyUsed).toBe(false);
      expect((await blocker.query("select 1 from request_rate_limits")).rows).toEqual([]);
      expect((await blocker.query("select 1 from leaderboard_entries where session_id = $1", [first.id])).rows).toEqual([]);
    } finally {
      await blocker.query("rollback").finally(() => blocker.release());
    }
  });

  it("shares ten admissions across a client's failures and retries while preserving each session's first rank", async () => {
    const firstRequestStarted = performance.now();
    const responses = await Promise.all(Array.from({ length: 5 }, (_, index) =>
      register(beforeMidnight, { puzzleId: currentPuzzle, nickname: `  푸들 #${index}  ` }, first.cookie),
    ));
    expect(responses.map((response) => response.status)).toEqual(Array(5).fill(200));
    const names = await Promise.all(responses.map(async (response) => (await response.json()).myEntry.nickname));
    expect(names[0]).toMatch(/^푸들 #[0-4]$/);
    expect(new Set(names).size).toBe(1);
    const persisted = await pool.query(`
      select e.session_id, e.nickname from leaderboard_entries e
      join game_sessions s on s.id = e.session_id where s.puzzle_id = $1
    `, [currentPuzzle]);
    expect(persisted.rows).toEqual([{ session_id: first.id, nickname: names[0] }]);

    const duplicate = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "New name" }, first.cookie);
    expect((await duplicate.json()).myEntry.nickname).toBe(names[0]);
    const two = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "Chef A" }, second.cookie);
    expect(two.status).toBe(200);
    expect((await two.json()).myEntry.nickname).toBe("Chef A");
    await expectError(await handleRegisterLeaderboard(registrationRequest("{", first.cookie), db, beforeMidnight), 400, "INVALID_REGISTRATION");
    await expectError(await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "Failed" }, failed.cookie), 403, "REGISTRATION_INELIGIBLE");

    async function quota() {
      const { rows: [bucket] } = await pool.query<{ attempts: number; expires_at: string; seconds: number }>(`
        select attempts, expires_at::text, ceil(extract(epoch from expires_at - clock_timestamp()))::int as seconds
        from request_rate_limits where scope = 'leaderboard-submit'
      `);
      return bucket;
    }
    const initialWindow = await quota();
    const elapsedSeconds = (performance.now() - firstRequestStarted) / 1_000;
    expect(initialWindow.attempts).toBe(9);
    expect(initialWindow.seconds).toBeGreaterThanOrEqual(Math.floor(60 - elapsedSeconds));
    expect(initialWindow.seconds).toBeLessThanOrEqual(60);
    await pool.query(`
      update request_rate_limits set expires_at = clock_timestamp() + interval '30 seconds'
      where scope = 'leaderboard-submit'
    `);
    const window = await quota();

    const contenders = [
      { session: third, nickname: "Two tries" },
      { session: fourth, nickname: "Three tries" },
    ];
    const competing = await Promise.all(contenders.map(({ session, nickname }) =>
      register(beforeMidnight, { puzzleId: currentPuzzle, nickname }, session.cookie),
    ));
    expect(competing.map(({ status }) => status).sort()).toEqual([200, 429]);
    const rejectedIndex = competing.findIndex(({ status }) => status === 429);
    const rejected = competing[rejectedIndex];
    await expectError(rejected, 429, "REGISTRATION_LIMIT");
    const full = await quota();
    const retryAfter = Number(rejected.headers.get("Retry-After"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeGreaterThanOrEqual(full.seconds);
    expect(retryAfter).toBeLessThanOrEqual(window.seconds);
    expect(full.attempts).toBe(10);
    expect(full.expires_at).toBe(window.expires_at);

    const blockedRequest = registrationRequest("{", first.cookie);
    await expectError(await handleRegisterLeaderboard(blockedRequest, db, beforeMidnight), 429, "REGISTRATION_LIMIT");
    expect(blockedRequest.bodyUsed).toBe(false);
    const { rows: registered } = await pool.query<{ session_id: string }>(`
      select e.session_id from leaderboard_entries e
      join game_sessions s on s.id = e.session_id where s.puzzle_id = $1
    `, [currentPuzzle]);
    const { session: acceptedSession } = contenders[competing.findIndex(({ status }) => status === 200)];
    expect(new Set(registered.map(({ session_id }) => session_id))).toEqual(new Set([first.id, second.id, acceptedSession.id]));
    const readWhileLimited = await read(beforeMidnight);
    expect(readWhileLimited.status).toBe(200);
    expect(await readWhileLimited.json()).toMatchObject({ registeredCount: 3, myEntry: null });

    const { session: rejectedSession, nickname: rejectedNickname } = contenders[rejectedIndex];
    const fromOtherIp = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: rejectedNickname }, rejectedSession.cookie, otherIp);
    expect(fromOtherIp.status).toBe(200);
    expect(await fromOtherIp.json()).toMatchObject({ registeredCount: 4, myEntry: { nickname: rejectedNickname } });

    const response = await read(beforeMidnight, third.cookie);
    const body = await response.json();
    expect(body.entries.map(({ rank, attempts, stars }: { rank: number; attempts: number; stars: number }) => [rank, attempts, stars]))
      .toEqual([[1, 1, 3], [1, 1, 3], [3, 2, 2], [4, 3, 1]]);
    expect(body.myEntry).toEqual({ rank: 3, nickname: "Two tries", attempts: 2, stars: 2, topIndex: 2 });
    expect(body.registeredCount).toBe(4);
    expect(body.stats.completed).toBe(5);
    for (const cookie of [failed.cookie, undefined]) {
      const publicBody = await (await read(beforeMidnight, cookie)).json();
      expect(publicBody).toEqual({ ...body, myEntry: null });
      for (const entry of publicBody.entries) expect(Object.keys(entry).sort()).toEqual(["attempts", "nickname", "rank", "stars"]);
      expect(JSON.stringify(publicBody)).not.toMatch(new RegExp(`${currentPuzzle}|${first.id}|${first.tokenHash}|비빔밥`));
    }

    await pool.query(`
      update request_rate_limits set expires_at = clock_timestamp() - interval '1 second'
      where scope = 'leaderboard-submit' and attempts = 10
    `);
    const last = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "Retry" }, fourth.cookie);
    expect(last.status).toBe(200);
    expect((await last.json()).myEntry).toEqual({ rank: 4, nickname: "Three tries", attempts: 3, stars: 1, topIndex: 3 });
  });

  it("computes a joint rank for the caller outside the bounded top entries", async () => {
    await pool.query(`
      with leaders as (
        insert into game_sessions (puzzle_id, token_hash, attempt_count, completed, success, stars)
        select $1, 'leader-' || n, 1, true, true, 3 from generate_series(1, $2::int) as n
        returning id, token_hash
      )
      insert into leaderboard_entries (session_id, nickname)
      select id, token_hash from leaders
    `, [crowdedPuzzle, DAILY_LEADERBOARD_LIMIT]);

    const tie = await addSession(crowdedPuzzle, 2, true, true);
    const me = await addSession(crowdedPuzzle, 2, true, true);
    expect((await register(crowdedDay, { puzzleId: crowdedPuzzle, nickname: "Tie" }, tie.cookie)).status).toBe(200);
    const response = await register(crowdedDay, { puzzleId: crowdedPuzzle, nickname: "My place" }, me.cookie);
    const body = await response.json();
    expect(body.entries).toHaveLength(DAILY_LEADERBOARD_LIMIT);
    expect(body.registeredCount).toBe(DAILY_LEADERBOARD_LIMIT + 2);
    expect(body.myEntry).toEqual({ rank: 21, nickname: "My place", attempts: 2, stars: 2, topIndex: null });
    const other = await (await read(crowdedDay, tie.cookie)).json();
    expect(other.myEntry).toEqual({ ...body.myEntry, nickname: "Tie" });
    expect(other.entries).toEqual(body.entries);
    const anonymous = await (await read(crowdedDay)).json();
    expect(anonymous).toEqual({ ...body, myEntry: null });
  });

  it("keeps legacy registrations ranked by completion attempt creation or session update", async () => {
    const response = await read(oldDay, yesterday.cookie);
    expect(response.status).toBe(200);
    const body = await response.json();
    const legacySession = { rank: 1, nickname: "Legacy session", attempts: 2, stars: 2 };
    const legacyAttempt = { rank: 2, nickname: "Legacy attempt", attempts: 2, stars: 2 };
    expect(body.entries).toEqual([legacySession, legacyAttempt]);
    expect(body.myEntry).toEqual({ ...legacyAttempt, topIndex: 1 });
    expect(body.registeredCount).toBe(2);
  });

  it("ranks real submissions by attempt count and accepted time, using session ID to display exact ties", async () => {
    const later = await addSession(rankingPuzzle, 0, false, false);
    const tieA = await addSession(rankingPuzzle, 0, false, false);
    const tieB = await addSession(rankingPuzzle, 0, false, false);
    const twoTries = await addSession(rankingPuzzle, 0, false, false);
    const cached = await addSession(rankingPuzzle, 0, false, false);
    const wrongAt = new Date("2026-01-16T00:00:00Z");
    const cachedAt = new Date("2026-01-16T00:30:00Z");
    const cachedWinAt = new Date("2026-01-16T01:00:00Z");
    const twoTryWinAt = new Date("2026-01-16T02:00:00Z");
    const tiedAt = new Date("2026-01-16T03:00:00.123Z");
    const laterAt = new Date("2026-01-16T04:00:00Z");

    const pendingId = randomUUID();
    const pairs = wrongSelections.map(({ slotId, optionId }) => [slotId, optionId]).sort();
    const comboKey = createHash("sha256").update(JSON.stringify(["food-tags-v1", pairs])).digest("hex");
    const imageUrl = `https://${DEFAULT_LEESFIELD_ASSET_HOST}/generated/leaderboard-fixture.png`;
    await pool.query(`
      with cached as (
        insert into image_cache (puzzle_id, combo_key, generation_id, status, image_url,
          provider_request_id, deadline_at, next_check_at)
        values ($1, $2, gen_random_uuid(), 'ready', $3, 'fixture', now(), now())
        returning id, generation_id
      )
      insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id, submitted_at)
      select $4, $5, $6, id, generation_id, $7 from cached
    `, [rankingPuzzle, comboKey, imageUrl, twoTries.id, pendingId, JSON.stringify(wrongSelections), wrongAt]);
    const poll = await handleCookStatus(new Request(`${cookEndpoint}/${pendingId}?puzzleId=${rankingPuzzle}`, {
      headers: { cookie: twoTries.cookie },
    }), db, pendingId);
    expect(poll.status).toBe(200);
    const pollBody = await poll.json();
    expect(pollBody).toMatchObject({ attemptNumber: 1, success: false });
    expect(pollBody).not.toHaveProperty("submittedAt");
    const completedWrongReplay = await cook(twoTries, pendingId, rankingDay, wrongSelections);
    expect(completedWrongReplay.status).toBe(200);
    expect(await completedWrongReplay.json()).toEqual(pollBody);
    expect((await pool.query("select id from pending_cooks where client_submission_id = $1", [pendingId])).rows).toEqual([]);

    const cachedWrongId = randomUUID();
    const cachedWrong = await cook(cached, cachedWrongId, cachedAt, wrongSelections);
    expect(cachedWrong.status).toBe(200);
    expect(await cachedWrong.json()).toMatchObject({ attemptNumber: 1, success: false, imageUrl });

    // Write the later results first so neither row insertion nor the database clock can decide rank.
    const solutions = [
      { session: later, time: laterAt, nickname: "Later", attempts: 1 },
      { session: twoTries, time: twoTryWinAt, nickname: "Two attempts", attempts: 2 },
      { session: cached, time: cachedWinAt, nickname: "Cached", attempts: 2 },
      { session: tieA, time: tiedAt, nickname: "Tie A", attempts: 1 },
      { session: tieB, time: tiedAt, nickname: "Tie B", attempts: 1 },
    ].map((solution) => ({ ...solution, submissionId: randomUUID() }));
    for (const { session, submissionId, time, attempts } of solutions) {
      const response = await cook(session, submissionId, time);
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({ attemptNumber: attempts, completed: true, success: true });
      expect(body).not.toHaveProperty("submittedAt");
      const replay = await cook(session, submissionId, rankingDay);
      expect(replay.status).toBe(200);
      expect(await replay.json()).toEqual(body);
    }
    const { rows: timestamps } = await pool.query<{ client_submission_id: string; submitted_at: Date }>(`
      select client_submission_id, submitted_at from cook_attempts where client_submission_id = any($1::uuid[])
    `, [[pendingId, cachedWrongId, ...solutions.map(({ submissionId }) => submissionId)]]);
    expect(new Map(timestamps.map(({ client_submission_id, submitted_at }) => [client_submission_id, submitted_at])))
      .toEqual(new Map([[pendingId, wrongAt], [cachedWrongId, cachedAt], ...solutions.map(({ submissionId, time }) => [submissionId, time] as const)]));

    const tied = solutions.filter(({ time }) => time === tiedAt)
      .sort((a, b) => a.session.id < b.session.id ? -1 : 1);
    const [lastRegistered, firstRegistered] = tied;
    const [laterSolution, twoTrySolution, cachedSolution] = solutions;
    for (const { session, nickname } of [twoTrySolution, cachedSolution, laterSolution, firstRegistered, lastRegistered]) {
      expect((await register(rankingDay, { puzzleId: rankingPuzzle, nickname }, session.cookie)).status).toBe(200);
    }

    const response = await read(rankingDay, lastRegistered.session.cookie);
    expect(response.status).toBe(200);
    const body = await response.json();
    const entries = [
      ...tied.map(({ nickname }) => ({ rank: 1, nickname, attempts: 1, stars: 3 })),
      { rank: 3, nickname: "Later", attempts: 1, stars: 3 },
      { rank: 4, nickname: "Cached", attempts: 2, stars: 2 },
      { rank: 5, nickname: "Two attempts", attempts: 2, stars: 2 },
    ];
    expect(body).toEqual({
      date: "2026-01-16",
      stats: { completed: 5, successRate: 100, distribution: { firstTry: 3, secondTry: 2, thirdTry: 0, failed: 0 } },
      registeredCount: 5,
      entries,
      myEntry: { ...entries[0], topIndex: 0 },
    });
    expect(await (await read(rankingDay)).json()).toEqual({ ...body, myEntry: null });
  });
});
