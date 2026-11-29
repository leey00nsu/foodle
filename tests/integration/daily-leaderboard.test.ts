import { randomUUID } from "node:crypto";

import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DAILY_LEADERBOARD_LIMIT } from "@/entities/puzzle";
import { createDatabase } from "@/server/db/client";
import { handleGetLeaderboard, handleRegisterLeaderboard } from "@/server/leaderboard/leaderboard-http";
import { hashSessionToken, SESSION_COOKIE_NAME } from "@/server/session";
import { seedDailyPuzzle } from "../../scripts/seed-data";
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
const emptyDay = new Date("2026-01-14T00:00:00.000Z");
const crowdedDay = new Date("2026-01-15T00:00:00.000Z");
const endpoint = "http://foodle.test/api/leaderboard";

type SessionFixture = Awaited<ReturnType<typeof addSession>>;

let databaseCreated = false;
let currentPuzzle: string;
let draftPuzzle: string;
let oldPuzzle: string;
let crowdedPuzzle: string;
let first: SessionFixture;
let second: SessionFixture;
let third: SessionFixture;
let fourth: SessionFixture;
let failed: SessionFixture;
let ongoing: SessionFixture;
let generationError: SessionFixture;
let yesterday: SessionFixture;
let draft: SessionFixture;

async function addSession(puzzleId: string, attempts: number, completed: boolean, success: boolean) {
  const token = randomUUID();
  const tokenHash = hashSessionToken(token);
  const { rows: [session] } = await pool.query<{ id: string }>(`
    insert into game_sessions (puzzle_id, token_hash, attempt_count, completed, success, stars)
    values ($1, $2, $3, $4, $5, $6) returning id
  `, [puzzleId, tokenHash, attempts, completed, success, completed ? (success ? 4 - attempts : 0) : null]);
  return { id: session.id, tokenHash, cookie: `${SESSION_COOKIE_NAME}=${token}` };
}

function read(now: Date, cookie?: string) {
  return handleGetLeaderboard(new Request(endpoint, { headers: cookie ? { cookie } : {} }), db, now);
}

function register(now: Date, body: unknown, cookie?: string) {
  return handleRegisterLeaderboard(new Request(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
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
      (select jsonb_agg(to_jsonb(p) order by p.id) from daily_puzzles p) as puzzles,
      (select jsonb_agg(to_jsonb(s) order by s.id) from game_sessions s) as sessions,
      (select jsonb_agg(to_jsonb(c) order by c.id) from pending_cooks c) as pending
  `)).rows;
}

beforeAll(async () => {
  await admin.query(`create database "${databaseName}"`);
  databaseCreated = true;
  await applyLegacyMigrations(db, 10);
  currentPuzzle = (await seedDailyPuzzle(db, "2026-01-12")).id;
  oldPuzzle = (await seedDailyPuzzle(db, "2026-01-11")).id;
  draftPuzzle = (await seedDailyPuzzle(db, "2026-01-13")).id;
  await pool.query("update daily_puzzles set status = 'draft' where id = $1", [draftPuzzle]);
  await seedDailyPuzzle(db, "2026-01-14");
  crowdedPuzzle = (await seedDailyPuzzle(db, "2026-01-15")).id;

  first = await addSession(currentPuzzle, 1, true, true);
  second = await addSession(currentPuzzle, 1, true, true);
  third = await addSession(currentPuzzle, 2, true, true);
  fourth = await addSession(currentPuzzle, 3, true, true);
  failed = await addSession(currentPuzzle, 3, true, false);
  ongoing = await addSession(currentPuzzle, 1, false, false);
  generationError = await addSession(currentPuzzle, 0, false, false);
  yesterday = await addSession(oldPuzzle, 1, true, true);
  draft = await addSession(draftPuzzle, 1, true, true);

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
  await migrate(db, { migrationsFolder: "drizzle" });
  expect(await legacyState()).toEqual(original);
});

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
    ]) {
      await expectError(await register(beforeMidnight, invalid, first.cookie), 400, "INVALID_REGISTRATION");
    }
    await expectError(await register(beforeMidnight, payload), 401, "SESSION_REQUIRED");
    for (const cookie of [failed.cookie, ongoing.cookie, generationError.cookie, yesterday.cookie, `${SESSION_COOKIE_NAME}=${randomUUID()}`]) {
      await expectError(await register(beforeMidnight, payload, cookie), 403, "REGISTRATION_INELIGIBLE");
    }
    await expectError(await register(beforeMidnight, { ...payload, puzzleId: oldPuzzle }, yesterday.cookie), 409, "REGISTRATION_CLOSED");
    await expectError(await register(afterMidnight, payload, first.cookie), 409, "REGISTRATION_CLOSED");
    await expectError(await read(afterMidnight, draft.cookie), 404, "PUZZLE_UNAVAILABLE");
    await expectError(await register(afterMidnight, { ...payload, puzzleId: draftPuzzle }, draft.cookie), 409, "REGISTRATION_CLOSED");
    expect((await pool.query("select count(*)::int as count from leaderboard_entries")).rows[0].count).toBe(0);
  });

  it("persists one immutable registration per successful session and returns 1, 1, 3 with a private row", async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, (_, index) =>
      register(beforeMidnight, { puzzleId: currentPuzzle, nickname: `  푸들 #${index}  ` }, first.cookie),
    ));
    expect(responses.map((response) => response.status)).toEqual(Array(8).fill(200));
    const names = await Promise.all(responses.map(async (response) => (await response.json()).myEntry.nickname));
    expect(names[0]).toMatch(/^푸들 #[0-7]$/);
    expect(new Set(names).size).toBe(1);
    const persisted = await pool.query("select session_id, nickname from leaderboard_entries");
    expect(persisted.rows).toEqual([{ session_id: first.id, nickname: names[0] }]);

    const duplicate = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "New name" }, first.cookie);
    expect((await duplicate.json()).myEntry.nickname).toBe(names[0]);
    const two = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "Chef A" }, second.cookie);
    expect(two.status).toBe(200);
    const three = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "Two tries" }, third.cookie);
    expect(three.status).toBe(200);

    const response = await read(beforeMidnight, third.cookie);
    const body = await response.json();
    expect(body.entries.map(({ rank, attempts, stars }: { rank: number; attempts: number; stars: number }) => [rank, attempts, stars]))
      .toEqual([[1, 1, 3], [1, 1, 3], [3, 2, 2]]);
    expect(body.myEntry).toEqual({ rank: 3, nickname: "Two tries", attempts: 2, stars: 2, topIndex: 2 });
    expect(body.registeredCount).toBe(3);
    expect(body.stats.completed).toBe(5);
    for (const cookie of [fourth.cookie, undefined]) {
      const publicBody = await (await read(beforeMidnight, cookie)).json();
      expect(publicBody).toEqual({ ...body, myEntry: null });
      for (const entry of publicBody.entries) expect(Object.keys(entry).sort()).toEqual(["attempts", "nickname", "rank", "stars"]);
      expect(JSON.stringify(publicBody)).not.toMatch(new RegExp(`${currentPuzzle}|${first.id}|${first.tokenHash}|비빔밥`));
    }

    const last = await register(beforeMidnight, { puzzleId: currentPuzzle, nickname: "Three tries" }, fourth.cookie);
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
});
