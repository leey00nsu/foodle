import { randomUUID } from "node:crypto";

import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { createDatabase } from "@/server/db/client";
import { dailyPuzzles, gameSessions, leaderboardEntries } from "@/server/db/schema";
import { handleSubmitResultFeedback } from "@/server/feedback/feedback-http";
import { getResultFeedbackPage } from "@/server/feedback/feedback-service";
import { hashSessionToken, playScopeForSession, SESSION_COOKIE_NAME } from "@/server/session";
import { migrateDatabase } from "../../scripts/migrate";
import { fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";

const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const admin = new Pool({ connectionString: adminUrl });
const databaseName = `foodle_feedback_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(databaseUrl.toString());
const endpoint = "http://foodle.test/api/feedback";
const now = new Date("2026-02-10T15:00:00.000Z");

let databaseCreated = false;
let pastPuzzle: string;
let todayPuzzle: string;
let otherPuzzle: string;
let draftPuzzle: string;
let futurePuzzle: string;
const winner = randomUUID();
const otherWinner = randomUUID();
const failedPlayer = randomUUID();

async function addPuzzle(puzzleDate: string, menuName: string, menuNameEn: string, status = "published") {
  const [{ id }] = await db.insert(dailyPuzzles).values({
    puzzleDate, status, menuName, menuNameEn, internalMenuName: menuName,
    targetImageUrl: "/fixture.svg", publicData: fixturePublicData, answerRecipe: fixtureRecipe,
    generationPrompt: "feedback fixture", generationSeed: 42,
  }).returning({ id: dailyPuzzles.id });
  return id;
}

async function addSession(puzzleId: string, token: string, outcome: "success" | "failure" | "ongoing") {
  const [{ id }] = await db.insert(gameSessions).values({
    puzzleId, tokenHash: hashSessionToken(token), completed: outcome !== "ongoing",
    success: outcome === "success", attemptCount: outcome === "failure" ? 3 : 1,
    stars: outcome === "success" ? 3 : outcome === "failure" ? 0 : null,
  }).returning({ id: gameSessions.id });
  return id;
}

beforeAll(async () => {
  await admin.query(`CREATE DATABASE ${databaseName}`);
  databaseCreated = true;
  await migrateDatabase(databaseUrl.toString());
  pastPuzzle = await addPuzzle("2026-02-10", "비빔밥", "Bibimbap");
  todayPuzzle = await addPuzzle("2026-02-11", "우동", "Udon");
  otherPuzzle = await addPuzzle("2026-02-09", "오므라이스", "Omurice");
  draftPuzzle = await addPuzzle("2026-02-08", "볶음밥", "Fried rice", "draft");
  futurePuzzle = await addPuzzle("2026-02-12", "김밥", "Gimbap");
  const sessionId = await addSession(pastPuzzle, winner, "success");
  await db.insert(leaderboardEntries).values({ sessionId, nickname: "Chef" });
  await addSession(pastPuzzle, otherWinner, "success");
  await addSession(todayPuzzle, failedPlayer, "failure");
  await addSession(otherPuzzle, winner, "ongoing");
  await addSession(draftPuzzle, winner, "success");
  await addSession(futurePuzzle, winner, "success");
});

afterEach(async () => {
  if (databaseCreated) await pool.query("delete from result_feedback");
});

afterAll(async () => {
  await pool.end();
  try {
    if (databaseCreated) await admin.query(`DROP DATABASE ${databaseName}`);
  } finally {
    await admin.end();
  }
});

function submit(body: unknown, token?: string, headers: Record<string, string> = {}) {
  return handleSubmitResultFeedback(new Request(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token !== undefined ? { Cookie: `${SESSION_COOKIE_NAME}=${token}` } : {}),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }), db, now);
}

async function expectFeedbackResponse(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual(body);
}

async function expectRejection(response: Response, status: number, code: string) {
  await expectFeedbackResponse(response, status, { error: { code } });
}

function newFeedback(puzzleId: string, message = "게임이 재미있었어요.") {
  return { puzzleId, requestId: randomUUID(), message };
}

async function savedFeedback() {
  const { rows } = await pool.query(
    "select puzzle_id, message, received_at from result_feedback order by puzzle_id, message",
  );
  return rows;
}

it("accepts 300 UTF-16 units for successful and failed puzzles, including a completed day across KST midnight", async () => {
  const sessions = await db.select().from(gameSessions).orderBy(gameSessions.id);
  const rankings = await db.select().from(leaderboardEntries).orderBy(leaderboardEntries.sessionId);
  const korean = `${"한".repeat(297)}\n😊`;
  const english = `  ${"A".repeat(292)}\nEnd  `;

  await expectFeedbackResponse(await submit(newFeedback(pastPuzzle, korean), winner, {
    [PLAY_SCOPE_HEADER]: playScopeForSession(winner),
  }), 200, { ok: true });
  await expectFeedbackResponse(await submit(newFeedback(todayPuzzle, english), failedPlayer), 200, { ok: true });

  const rows = await savedFeedback();
  expect(rows).toEqual(expect.arrayContaining([
    { puzzle_id: pastPuzzle, message: korean, received_at: expect.any(Date) },
    { puzzle_id: todayPuzzle, message: english.trim(), received_at: expect.any(Date) },
  ]));
  expect(rows).toHaveLength(2);
  expect(await db.select().from(gameSessions).orderBy(gameSessions.id)).toEqual(sessions);
  expect(await db.select().from(leaderboardEntries).orderBy(leaderboardEntries.sessionId)).toEqual(rankings);
});

it("rejects malformed, over-limit and ineligible submissions without inserting rows", async () => {
  const valid = newFeedback(pastPuzzle);
  for (const invalid of [
    "{", { ...valid, message: " \r\n\t" }, { ...valid, message: "한".repeat(301) },
    { ...valid, message: "A".repeat(301) }, { ...valid, message: "😊".repeat(150) + "A" },
    { ...valid, message: "A".repeat(300) + " " },
    { ...valid, message: "\u0000" }, { ...valid, message: "\ud800" },
    { ...valid, puzzleId: "invalid" }, { ...valid, requestId: "invalid" }, { ...valid, email: "extra" },
  ]) {
    await expectRejection(await submit(invalid, winner), 400, "INVALID_FEEDBACK");
  }
  await expectRejection(await submit(valid, winner, { "Content-Type": "text/plain" }), 400, "INVALID_FEEDBACK");
  await expectRejection(await submit(valid), 401, "SESSION_REQUIRED");
  await expectRejection(await submit(valid, winner, {
    [PLAY_SCOPE_HEADER]: playScopeForSession(otherWinner),
  }), 401, "SESSION_REQUIRED");
  await expectRejection(await submit(valid, randomUUID()), 403, "FEEDBACK_INELIGIBLE");
  for (const puzzleId of [randomUUID(), otherPuzzle, draftPuzzle, futurePuzzle, todayPuzzle]) {
    await expectRejection(await submit(newFeedback(puzzleId), winner), 403, "FEEDBACK_INELIGIBLE");
  }
  expect(await savedFeedback()).toEqual([]);
});

it("deduplicates concurrent requests and a committed response lost before retry, scoped to the play session", async () => {
  const input = newFeedback(pastPuzzle, "Concurrent request");
  const concurrent = await Promise.all([
    submit(input, winner),
    submit({ ...input, requestId: input.requestId.toUpperCase() }, winner),
  ]);
  for (const response of concurrent) await expectFeedbackResponse(response, 200, { ok: true });
  expect(await savedFeedback()).toHaveLength(1);

  const lost = newFeedback(pastPuzzle, "Response not delivered");
  await submit(lost, winner); // The client never consumes this response.
  const committed = await savedFeedback();
  expect(committed).toHaveLength(2);
  expect(committed[1].message).toBe(lost.message);
  await expectFeedbackResponse(await submit(lost, winner), 200, { ok: true });
  expect(await savedFeedback()).toEqual(committed);

  await expectFeedbackResponse(await submit({ ...input, message: "Second session" }, otherWinner), 200, { ok: true });
  expect((await savedFeedback()).map(({ message }) => message)).toEqual([
    "Concurrent request", "Response not delivered", "Second session",
  ]);
});

it("returns a generic retryable error without storing a rejected write, then accepts the same request", async () => {
  const input = newFeedback(pastPuzzle, "Retry this message");
  await pool.query("alter table result_feedback add constraint fixture_reject_feedback check (false)");
  try {
    await expectRejection(await submit(input, winner), 503, "FEEDBACK_UNAVAILABLE");
    expect(await savedFeedback()).toEqual([]);
  } finally {
    await pool.query("alter table result_feedback drop constraint fixture_reject_feedback");
  }
  await expectFeedbackResponse(await submit(input, winner), 200, { ok: true });
  expect(await savedFeedback()).toEqual([{ puzzle_id: pastPuzzle, message: input.message, received_at: expect.any(Date) }]);
});

it("pages 21 tied timestamps in a fixed order with the matching dish and full message", async () => {
  expect(await getResultFeedbackPage(db, 3)).toEqual({ page: 1, pageCount: 1, entries: [] });
  const receivedAt = new Date("2026-02-11T02:00:00.000Z");
  const bibimbap = { puzzleId: pastPuzzle, puzzleDate: "2026-02-10", menuName: "비빔밥", menuNameEn: "Bibimbap" };
  const udon = { puzzleId: todayPuzzle, puzzleDate: "2026-02-11", menuName: "우동", menuNameEn: "Udon" };
  const expected = Array.from({ length: 21 }, (_, index) => ({
    ...(index % 2 === 0 ? bibimbap : udon),
    id: (21 - index).toString(16).padStart(64, "0"),
    message: `의견 ${index}\n<strong>literal</strong>`,
    receivedAt,
  }));
  for (const row of [...expected].reverse()) {
    await pool.query("insert into result_feedback values ($1, $2, $3, $4)",
      [row.id, row.puzzleId, row.message, row.receivedAt]);
  }

  expect(await getResultFeedbackPage(db)).toEqual({ page: 1, pageCount: 2, entries: expected.slice(0, 20) });
  const lastPage = { page: 2, pageCount: 2, entries: expected.slice(20) };
  expect(await getResultFeedbackPage(db, 2)).toEqual(lastPage);
  expect(await getResultFeedbackPage(db, 99)).toEqual(lastPage);
  expect((await getResultFeedbackPage(db, 0)).page).toBe(1);

  const older = new Date("2026-02-11T01:00:00.000Z");
  const higherId = "f".repeat(64);
  await pool.query("insert into result_feedback values ($1, $2, $3, $4)", [higherId, todayPuzzle, "Older", older]);
  expect((await getResultFeedbackPage(db, 2)).entries).toEqual([
    expected[20], { ...udon, id: higherId, message: "Older", receivedAt: older },
  ]);
});
