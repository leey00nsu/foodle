import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fixturePublicData, fixtureRecipe, seedDailyPuzzle } from "../../scripts/seed-data";
import type { CookSelection } from "../../src/lib/contracts";
import { toKstDate } from "../../src/lib/kst-date";
import { hashSessionToken } from "../../src/lib/session";

const adminDatabaseUrl =
  process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/foodle";

const correctSelections: CookSelection[] = fixtureRecipe.slots.map((slot) => ({
  slotId: slot.slotId,
  optionId: slot.optionId,
}));

const wrongSelections: CookSelection[] = fixturePublicData.slots.map((slot) => ({
  slotId: slot.id,
  optionId: slot.options.find(
    (option) =>
      option.id !== fixtureRecipe.slots.find((answer) => answer.slotId === slot.id)?.optionId,
  )!.id,
}));

let databaseName = "";
let testDatabaseUrl = "";
let databasePool: Pool;
let appProcess: ChildProcess | undefined;
let appLogs = "";
let baseUrl = "";
let puzzleId = "";

function databaseUrlFor(name: string) {
  const url = new URL(adminDatabaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

async function availablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("사용 가능한 포트를 찾지 못했습니다."));
        return;
      }
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function waitForApp(url: string) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (appProcess?.exitCode !== null && appProcess?.exitCode !== undefined) {
      throw new Error(`Next.js process exited early.\n${appLogs}`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // The server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Next.js did not become ready.\n${appLogs}`);
}

async function stopApp() {
  if (!appProcess?.pid || appProcess.exitCode !== null) {
    return;
  }

  try {
    process.kill(-appProcess.pid, "SIGTERM");
  } catch {
    appProcess.kill("SIGTERM");
  }

  await Promise.race([
    new Promise<void>((resolve) => appProcess?.once("exit", () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 5_000)),
  ]);

  if (appProcess.exitCode === null) {
    try {
      process.kill(-appProcess.pid, "SIGKILL");
    } catch {
      appProcess.kill("SIGKILL");
    }
  }
}

async function startSession() {
  const response = await fetch(`${baseUrl}/api/puzzles/today`);
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  expect(cookie).toMatch(/^foodle_session=/);
  const body = await response.json();
  expect(body.status).toBe("available");
  return { cookie: cookie!, body, response };
}

async function getToday(cookie?: string) {
  const response = await fetch(`${baseUrl}/api/puzzles/today`, {
    headers: cookie ? { cookie } : undefined,
  });
  return { response, body: await response.json() };
}

async function submit(
  cookie: string | undefined,
  selections: CookSelection[],
  submissionId = randomUUID(),
) {
  const response = await fetch(cookRequest(cookie, selections, submissionId));
  return { response, body: await response.json(), submissionId };
}

function cookRequest(
  cookie: string | undefined,
  selections: CookSelection[],
  submissionId: string,
) {
  return new Request(`${baseUrl}/api/cook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ puzzleId, submissionId, selections }),
  });
}

function tokenFromCookie(cookie: string) {
  return cookie.slice(cookie.indexOf("=") + 1);
}

async function sessionIdForCookie(cookie: string) {
  const result = await databasePool.query<{ id: string }>(
    "select id from game_sessions where puzzle_id = $1 and token_hash = $2",
    [puzzleId, hashSessionToken(tokenFromCookie(cookie))],
  );
  expect(result.rows).toHaveLength(1);
  return result.rows[0].id;
}

beforeAll(async () => {
  databaseName = `foodle_test_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  testDatabaseUrl = databaseUrlFor(databaseName);

  const adminPool = new Pool({ connectionString: adminDatabaseUrl });
  try {
    await adminPool.query(`create database "${databaseName}"`);
  } finally {
    await adminPool.end();
  }

  process.env.DATABASE_URL = testDatabaseUrl;
  const { migrateDatabase } = await import("../../scripts/migrate");
  await migrateDatabase(testDatabaseUrl);

  const { createDatabase } = await import("../../src/db/client");
  const seededDatabase = createDatabase(testDatabaseUrl);
  const fixtureDate = toKstDate(new Date());
  try {
    const firstSeed = await seedDailyPuzzle(seededDatabase.db, fixtureDate);
    const beforeRerun = await seededDatabase.pool.query<{
      id: string;
      answer_recipe: unknown;
    }>("select id, answer_recipe from daily_puzzles where puzzle_date = $1", [fixtureDate]);
    const secondSeed = await seedDailyPuzzle(seededDatabase.db, fixtureDate);
    const afterRerun = await seededDatabase.pool.query<{
      id: string;
      answer_recipe: unknown;
    }>("select id, answer_recipe from daily_puzzles where puzzle_date = $1", [fixtureDate]);
    expect(firstSeed.inserted).toBe(true);
    expect(secondSeed).toEqual({ id: firstSeed.id, inserted: false });
    expect(beforeRerun.rows).toEqual(afterRerun.rows);
    puzzleId = firstSeed.id;
  } finally {
    await seededDatabase.pool.end();
  }

  databasePool = new Pool({ connectionString: testDatabaseUrl });
  const firstSlot = fixturePublicData.slots[0];
  const extraFields = {
    slots: [
      {
        ...firstSlot,
        answerId: fixtureRecipe.slots[0].optionId,
        options: [
          { ...firstSlot.options[0], promptEn: "private ingredient hint" },
          ...firstSlot.options.slice(1),
        ],
      },
      ...fixturePublicData.slots.slice(1),
    ],
  };
  await databasePool.query("update daily_puzzles set public_data = $1 where id = $2", [
    extraFields,
    puzzleId,
  ]);
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  appProcess = spawn(
    "pnpm",
    ["exec", "next", "dev", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: process.cwd(),
      detached: true,
      env: {
        ...process.env,
        DATABASE_URL: testDatabaseUrl,
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  appProcess.stdout?.on("data", (chunk) => {
    appLogs = `${appLogs}${String(chunk)}`.slice(-12_000);
  });
  appProcess.stderr?.on("data", (chunk) => {
    appLogs = `${appLogs}${String(chunk)}`.slice(-12_000);
  });
  await waitForApp(baseUrl);
});

afterAll(async () => {
  await stopApp();
  await databasePool?.end();

  if (databaseName) {
    const adminPool = new Pool({ connectionString: adminDatabaseUrl });
    try {
      await adminPool.query(`drop database if exists "${databaseName}" with (force)`);
    } finally {
      await adminPool.end();
    }
  }
});

describe("Foodle HTTP and PostgreSQL contract", () => {
  it("serves the same safe public puzzle to isolated anonymous sessions", async () => {
    const first = await startSession();
    const second = await startSession();

    expect(first.cookie).not.toBe(second.cookie);
    expect(first.body.puzzle).toEqual(second.body.puzzle);
    expect(first.body.puzzle.slots).toEqual(fixturePublicData.slots);
    const serialized = JSON.stringify(first.body);
    expect(serialized).not.toContain("answerRecipe");
    expect(serialized).not.toContain("internalMenuName");
    expect(serialized).not.toContain("generationPrompt");
    expect(serialized).not.toContain("generationSeed");
    expect(serialized).not.toContain("bibimbap");
    expect(serialized).not.toContain(fixtureRecipe.title);
    const image = await fetch(new URL(first.body.puzzle.targetImageUrl, baseUrl));
    expect(image.status).toBe(200);
    expect(await image.text()).not.toContain("비빔밥");
    expect(first.response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("returns unavailable without leaking an answer when no puzzle is published", async () => {
    await databasePool.query("update daily_puzzles set status = 'draft' where id = $1", [puzzleId]);
    try {
      const { body } = await getToday();
      expect(body).toEqual({ status: "unavailable" });
    } finally {
      await databasePool.query("update daily_puzzles set status = 'published' where id = $1", [
        puzzleId,
      ]);
    }
  });

  it("does not spend an attempt for missing sessions or invalid selections", async () => {
    const missingSession = await submit(undefined, correctSelections);
    expect(missingSession.response.status).toBe(428);
    expect(missingSession.body.error.code).toBe("SESSION_REQUIRED");

    const session = await startSession();
    const invalid = await submit(session.cookie, [
      ...correctSelections.slice(0, 4),
      { slotId: "foreign-slot", optionId: "foreign-option" },
    ]);
    expect(invalid.response.status).toBe(400);
    expect(invalid.body.error.code).toBe("INVALID_REQUEST");

    const restored = await getToday(session.cookie);
    expect(restored.body.progress.attemptsUsed).toBe(0);
    expect(restored.body.progress.remainingAttempts).toBe(3);
  });

  it("restores progress without exposing it to another session", async () => {
    const owner = await startSession();
    const outsider = await startSession();
    const attempt = await submit(owner.cookie, wrongSelections);
    expect(attempt.response.status).toBe(200);
    expect(attempt.body.remainingAttempts).toBe(2);
    expect(attempt.body.recipe).toBeUndefined();
    expect(attempt.body.slots.map((slot: { slotId: string }) => slot.slotId)).toEqual(
      fixturePublicData.slots.map((slot) => slot.id),
    );

    const restored = await getToday(owner.cookie);
    const isolated = await getToday(outsider.cookie);
    expect(restored.body.progress.attemptsUsed).toBe(1);
    expect(restored.body.progress.attempts).toHaveLength(1);
    expect(restored.body.progress.recipe).toBeUndefined();
    expect(isolated.body.progress.attemptsUsed).toBe(0);
  });

  it("is idempotent and preserves replay priority across KST midnight", async () => {
    const session = await startSession();
    const submissionId = randomUUID();
    const [first, replay] = await Promise.all([
      submit(session.cookie, correctSelections, submissionId),
      submit(session.cookie, [...correctSelections].reverse(), submissionId),
    ]);
    expect(first.response.status).toBe(200);
    expect(replay.response.status).toBe(200);
    expect(first.body.stars).toBe(3);
    expect(first.body.recipe.title).toBe(fixtureRecipe.title);
    expect(replay.body).toEqual(first.body);

    const { createDatabase } = await import("../../src/db/client");
    const { handleCookRequest } = await import("../../src/services/cook-http");
    const { getTodayPuzzle } = await import("../../src/services/game-service");
    const directDatabase = createDatabase(testDatabaseUrl);
    const afterMidnight = new Date(`${toKstDate(new Date())}T15:00:00.000Z`);
    try {
      const midnightReplay = await handleCookRequest(
        cookRequest(session.cookie, correctSelections, submissionId),
        directDatabase.db,
        afterMidnight,
      );
      expect(midnightReplay.status).toBe(first.response.status);
      expect(await midnightReplay.json()).toEqual(first.body);

      const conflict = await handleCookRequest(
        cookRequest(session.cookie, wrongSelections, submissionId),
        directDatabase.db,
        afterMidnight,
      );
      expect(conflict.status).toBe(409);
      expect(await conflict.json()).toMatchObject({
        error: { code: "SUBMISSION_CONFLICT" },
      });
      const expired = await handleCookRequest(
        cookRequest(session.cookie, correctSelections, randomUUID()),
        directDatabase.db,
        afterMidnight,
      );
      expect(expired.status).toBe(409);
      expect(await expired.json()).toMatchObject({
        error: { code: "PUZZLE_EXPIRED", reloadToday: true },
      });
      await expect(
        getTodayPuzzle(directDatabase.db, tokenFromCookie(session.cookie), afterMidnight),
      ).resolves.toEqual({ status: "unavailable" });
    } finally {
      await directDatabase.pool.end();
    }

    const sessionId = await sessionIdForCookie(session.cookie);
    const count = await databasePool.query<{ count: string }>(
      "select count(*)::text as count from cook_attempts where session_id = $1",
      [sessionId],
    );
    expect(count.rows[0].count).toBe("1");
  });

  it("awards 2, 1, and 0 stars at the remaining boundaries", async () => {
    const secondTry = await startSession();
    await submit(secondTry.cookie, wrongSelections);
    const twoStars = await submit(secondTry.cookie, correctSelections);
    expect(twoStars.body.stars).toBe(2);

    const thirdTry = await startSession();
    await submit(thirdTry.cookie, wrongSelections);
    await submit(thirdTry.cookie, wrongSelections);
    const oneStar = await submit(thirdTry.cookie, correctSelections);
    expect(oneStar.body.stars).toBe(1);

    const failed = await startSession();
    await submit(failed.cookie, wrongSelections);
    await submit(failed.cookie, wrongSelections);
    const zeroStars = await submit(failed.cookie, wrongSelections);
    expect(zeroStars.body).toMatchObject({ completed: true, success: false, stars: 0 });
    expect(zeroStars.body.recipe.title).toBe(fixtureRecipe.title);
  });

  it("accepts only one concurrent final attempt", async () => {
    const session = await startSession();
    await submit(session.cookie, wrongSelections);
    await submit(session.cookie, wrongSelections);

    const [wrong, correct, concurrentRead] = await Promise.all([
      submit(session.cookie, wrongSelections),
      submit(session.cookie, correctSelections),
      getToday(session.cookie),
    ]);
    expect([wrong.response.status, correct.response.status].sort()).toEqual([200, 409]);
    expect(concurrentRead.response.status).toBe(200);
    const progress = concurrentRead.body.progress;
    expect([2, 3]).toContain(progress.attemptsUsed);
    expect(progress.attempts).toHaveLength(progress.attemptsUsed);
    expect(progress.remainingAttempts).toBe(3 - progress.attemptsUsed);
    expect(progress.completed).toBe(progress.attemptsUsed === 3);

    const sessionId = await sessionIdForCookie(session.cookie);
    const state = await databasePool.query<{ attempt_count: number; attempts: string }>(
      `select s.attempt_count, count(a.id)::text as attempts
       from game_sessions s
       left join cook_attempts a on a.session_id = s.id
       where s.id = $1
       group by s.id`,
      [sessionId],
    );
    expect(state.rows[0]).toEqual({ attempt_count: 3, attempts: "3" });
  });

  it("rolls back the attempt and completion update together on a forced DB failure", async () => {
    const session = await startSession();
    await submit(session.cookie, wrongSelections);
    await submit(session.cookie, wrongSelections);
    const sessionId = await sessionIdForCookie(session.cookie);
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);

    await databasePool.query(`
      create or replace function reject_test_session_completion()
      returns trigger as $$
      begin
        if new.id = '${sessionId}'::uuid and new.attempt_count = 3 then
          raise exception 'forced integration rollback';
        end if;
        return new;
      end;
      $$ language plpgsql;
      create trigger reject_test_session_completion
      before update on game_sessions
      for each row execute function reject_test_session_completion();
    `);

    try {
      const failed = await submit(session.cookie, correctSelections);
      expect(failed.response.status).toBe(500);
      expect(failed.body.error.code).toBe("INTERNAL_ERROR");

      const state = await databasePool.query<{
        attempt_count: number;
        completed: boolean;
        attempts: string;
      }>(
        `select s.attempt_count, s.completed, count(a.id)::text as attempts
         from game_sessions s
         left join cook_attempts a on a.session_id = s.id
         where s.id = $1
         group by s.id`,
        [sessionId],
      );
      expect(state.rows[0]).toEqual({ attempt_count: 2, completed: false, attempts: "2" });
    } finally {
      await databasePool.query(
        "drop trigger if exists reject_test_session_completion on game_sessions",
      );
      await databasePool.query("drop function if exists reject_test_session_completion() ");
    }
  });
});
