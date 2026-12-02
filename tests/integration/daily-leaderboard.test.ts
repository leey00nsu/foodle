import { randomUUID } from "node:crypto";

import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DAILY_LEADERBOARD_LIMIT, type CookSelection } from "@/entities/puzzle";
import { createDatabase } from "@/server/db/client";
import { composeFoodTagPrompt } from "@/server/generation/food-tag-prompt";
import { DEFAULT_LEESFIELD_MODEL } from "@/server/generation/image-profile";
import { handleGetLeaderboard, handleRegisterLeaderboard } from "@/server/leaderboard/leaderboard-http";
import { handleCookRequest, handleCookStatus } from "@/server/play";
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

function register(now: Date, body: unknown, cookie?: string) {
  return handleRegisterLeaderboard(new Request(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  }), db, now);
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
        - 'blueprint_version' - 'blueprint' - 'image_mode' order by p.id)
        from daily_puzzles p) as puzzles,
      (select jsonb_agg(to_jsonb(s) order by s.id) from game_sessions s) as sessions,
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
  await migrate(db, { migrationsFolder: "drizzle" });
  expect(await legacyState()).toEqual(original);
  const { rows: converted } = await pool.query(`
    select id from daily_puzzles
    where combination_prompt_version is not null or combination_prompts is not null
      or blueprint_version is not null or blueprint is not null or image_mode is not null
  `);
  expect(converted).toEqual([]);
  const { rows: [legacyTimestamps] } = await pool.query(`
    select (select array_agg(submitted_at) from cook_attempts) as attempts,
      (select array_agg(submitted_at) from pending_cooks) as pending
  `);
  expect(legacyTimestamps).toEqual({ attempts: [null, null], pending: [null] });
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
      { ...payload, submittedAt: "2000-01-01T00:00:00Z", registeredAt: "2000-01-01T00:00:00Z" },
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
    expect((await (await read(beforeMidnight)).json()).registeredCount).toBe(0);
  });

  it("persists one immutable registration per successful session and returns 1, 1, 3 with a private row", async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, (_, index) =>
      register(beforeMidnight, { puzzleId: currentPuzzle, nickname: `  푸들 #${index}  ` }, first.cookie),
    ));
    expect(responses.map((response) => response.status)).toEqual(Array(8).fill(200));
    const names = await Promise.all(responses.map(async (response) => (await response.json()).myEntry.nickname));
    expect(names[0]).toMatch(/^푸들 #[0-7]$/);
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
    const pending = await cook(twoTries, pendingId, wrongAt, wrongSelections);
    expect(pending.status).toBe(202);
    const pendingBody = { status: "pending", puzzleId: rankingPuzzle, submissionId: pendingId };
    expect(await pending.json()).toEqual(pendingBody);
    const pendingReplay = await cook(twoTries, pendingId, cachedAt, wrongSelections);
    expect(pendingReplay.status).toBe(202);
    expect(await pendingReplay.json()).toEqual(pendingBody);
    const { rows: [reserved] } = await pool.query(
      "select submitted_at::text as accepted_at, cache_id from pending_cooks where client_submission_id = $1",
      [pendingId],
    );
    expect(new Date(reserved.accepted_at)).toEqual(wrongAt);

    // Make a provider result available without an external call, then resolve it through GET.
    await pool.query(`
      update image_cache set status = 'ready', image_url = '/fixture-cook.webp', provider_request_id = 'fixture'
      where id = $1
    `, [reserved.cache_id]);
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
    expect(await cachedWrong.json()).toMatchObject({ attemptNumber: 1, success: false, imageUrl: "/fixture-cook.webp" });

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
