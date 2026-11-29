import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import { createDatabase } from "@/server/db/client";
import { dailyPuzzles, gameSessions, leaderboardEntries } from "@/server/db/schema";
import { handleGetArchiveDetail } from "@/server/puzzle-archive/archive-http";
import { getCookbookDishes, getPublishedDates } from "@/server/puzzle-archive/archive-service";
import { hashSessionToken, SESSION_COOKIE_NAME } from "@/server/session";

import { fixtureRecipe, seedDailyPuzzle } from "../../scripts/seed-data";
import { threeSlotPayload, threeSlotSource } from "../fixtures/authored-puzzle";

const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const admin = new Pool({ connectionString: adminUrl });
const databaseName = `foodle_archive_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const { db, pool } = createDatabase(databaseUrl.toString());

const beforeMidnight = new Date("2026-01-12T14:59:59.999Z");
const afterMidnight = new Date("2026-01-12T15:00:00.000Z");
const draftDate = "2026-01-09";
const rankedDate = "2026-01-10";
const emptyDate = "2026-01-11";
const uncategorizedDate = "2026-01-12";
const today = "2026-01-13";
const future = "2026-01-14";

let databaseCreated = false;
let rankedPuzzleId: string;
let emptyPuzzleId: string;
let uncategorizedPuzzleId: string;
let oldCookie: string;
let todayCookie: string;
let failedCookie: string;
let unfinishedCookie: string;
let draftCookie: string;
let futureCookie: string;

const oldRank = { rank: 1, nickname: "어제 셰프", attempts: 2, stars: 2 };
const todayRank = { rank: 1, nickname: "오늘 셰프", attempts: 1, stars: 3 };
const slotLabels = ["흰밥", "소고기", "시금치", "고추장", "달걀"];
const poolLabels = ["흰밥", "소고기", "시금치"];
const poolIconUrls = ["/fixtures/ingredient-a.png", "/fixtures/ingredient-b.png", "/fixtures/ingredient-c.png"];

async function addSession(puzzleId: string, state: "success" | "failed" | "unfinished", rank?: typeof oldRank) {
  const token = randomUUID();
  const [session] = await db.insert(gameSessions).values({
    puzzleId,
    tokenHash: hashSessionToken(token),
    completed: state !== "unfinished",
    success: state === "success",
    attemptCount: rank?.attempts ?? (state === "failed" ? 3 : 1),
    stars: rank?.stars ?? (state === "failed" ? 0 : null),
  }).returning({ id: gameSessions.id });
  if (rank) await db.insert(leaderboardEntries).values({ sessionId: session.id, nickname: rank.nickname });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function read(date: string, cookie?: string, now = afterMidnight) {
  const request = new Request(`http://foodle.test/api/puzzles/archive/${date}`, { headers: cookie ? { cookie } : {} });
  return handleGetArchiveDetail(request, db, date, now);
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code } });
}

beforeAll(async () => {
  await admin.query(`create database "${databaseName}"`);
  databaseCreated = true;
  await migrate(db, { migrationsFolder: "drizzle" });

  ({ id: rankedPuzzleId } = await seedDailyPuzzle(db, rankedDate));
  ({ id: emptyPuzzleId } = await seedDailyPuzzle(db, emptyDate));
  ({ id: uncategorizedPuzzleId } = await seedDailyPuzzle(db, uncategorizedDate));
  const { id: draftId } = await seedDailyPuzzle(db, draftDate);
  const { id: todayId } = await seedDailyPuzzle(db, today);
  const { id: futureId } = await seedDailyPuzzle(db, future);
  const poolRecipe = parseAuthoredRecipe(threeSlotPayload, { ...threeSlotSource, mode: "ingredient-pool" });
  if (!poolRecipe?.publicData.ingredientPool) throw new Error("Expected an ingredient-pool puzzle fixture.");
  const ingredientIcons = Object.fromEntries(poolRecipe.publicData.ingredientPool.map(({ id, slotId, optionId }) => {
    const answerIndex = poolRecipe.answerRecipe.slots.findIndex((answer) =>
      answer.slotId === slotId && answer.optionId === optionId);
    return [id, poolIconUrls[answerIndex] ?? `/fixtures/${id}.png`];
  }));
  await db.update(dailyPuzzles).set({
    publicData: poolRecipe.publicData, answerRecipe: poolRecipe.answerRecipe,
  }).where(eq(dailyPuzzles.id, emptyPuzzleId));
  await db.update(dailyPuzzles).set({
    publicData: { ...poolRecipe.publicData, ingredientIcons }, answerRecipe: poolRecipe.answerRecipe,
  }).where(eq(dailyPuzzles.id, todayId));
  await db.update(dailyPuzzles).set({
    answerRecipe: { ...fixtureRecipe, title: "소고기 비빔밥" }, targetImageUrl: "/archive-cover.webp",
  }).where(eq(dailyPuzzles.id, rankedPuzzleId));
  await db.update(dailyPuzzles).set({
    internalMenuName: "uncatalogued-fixture", answerRecipe: { ...fixtureRecipe, title: "특별한 지난 요리" },
  }).where(eq(dailyPuzzles.id, uncategorizedPuzzleId));
  await db.update(dailyPuzzles).set({ status: "draft" }).where(eq(dailyPuzzles.id, draftId));

  oldCookie = await addSession(rankedPuzzleId, "success", oldRank);
  todayCookie = await addSession(todayId, "success", todayRank);
  failedCookie = await addSession(todayId, "failed");
  unfinishedCookie = await addSession(todayId, "unfinished");
  draftCookie = await addSession(draftId, "success", oldRank);
  futureCookie = await addSession(futureId, "success", oldRank);
});

afterAll(async () => {
  await pool.end();
  try {
    if (databaseCreated) await admin.query(`drop database "${databaseName}"`);
  } finally {
    await admin.end();
  }
});

describe("published puzzle archive", () => {
  it("lists past published cookbook dishes newest first and exposes only eligible calendar dates", async () => {
    expect(await getCookbookDishes(db, beforeMidnight)).toHaveLength(2);
    expect(await getCookbookDishes(db, afterMidnight)).toEqual([
      {
        date: uncategorizedDate, title: "특별한 지난 요리", imageUrl: "/fixture-target.svg",
        puzzleId: uncategorizedPuzzleId, category: undefined,
      },
      {
        date: emptyDate, title: fixtureRecipe.title, imageUrl: "/fixture-target.svg",
        puzzleId: emptyPuzzleId, category: "korean",
      },
      {
        date: rankedDate, title: "소고기 비빔밥", imageUrl: "/archive-cover.webp",
        puzzleId: rankedPuzzleId, category: "korean",
      },
    ]);
    expect((await getPublishedDates(db, beforeMidnight)).sort()).toEqual([rankedDate, emptyDate, uncategorizedDate]);
    expect((await getPublishedDates(db, afterMidnight)).sort()).toEqual([rankedDate, emptyDate, uncategorizedDate, today]);
  });

  it("returns labels only for legacy slot and pool puzzles, with an optional cookie-owned rank", async () => {
    const anonymous = await read(rankedDate);
    const publicDetail = {
      date: rankedDate, title: "소고기 비빔밥", imageUrl: "/archive-cover.webp",
      ingredientLabels: slotLabels,
      leaderboard: { registeredCount: 1, entries: [oldRank], myEntry: null },
    };
    expect(anonymous.status).toBe(200);
    expect(anonymous.headers.get("cache-control")).toBe("private, no-store");
    expect(await anonymous.json()).toEqual(publicDetail);
    expect(await (await read(rankedDate, todayCookie)).json()).toEqual(publicDetail);
    expect(await (await read(rankedDate, oldCookie)).json()).toEqual({
      ...publicDetail, leaderboard: { ...publicDetail.leaderboard, myEntry: { ...oldRank, topIndex: 0 } },
    });
    expect(await (await read(emptyDate)).json()).toEqual({
      date: emptyDate, title: fixtureRecipe.title, imageUrl: "/fixture-target.svg",
      ingredientLabels: poolLabels,
      leaderboard: { registeredCount: 0, entries: [], myEntry: null },
    });
  });

  it("rejects malformed dates, absent puzzles, drafts and future publications even with a completed cookie", async () => {
    for (const invalid of ["2026-1-12", "2026-02-30", "0000-01-01"]) {
      await expectError(await read(invalid, todayCookie), 400, "INVALID_DATE");
    }
    await expectError(await read("2026-01-08"), 404, "PUZZLE_UNAVAILABLE");
    await expectError(await read(draftDate, draftCookie), 404, "PUZZLE_UNAVAILABLE");
    await expectError(await read(future, futureCookie), 404, "PUZZLE_UNAVAILABLE");
    await expectError(await read(today, todayCookie, beforeMidnight), 404, "PUZZLE_UNAVAILABLE");
  });

  it("gates today's pixel recipe and returns only answer icon URLs in label order", async () => {
    for (const cookie of [undefined, oldCookie, unfinishedCookie]) {
      await expectError(await read(today, cookie), 403, "PUZZLE_COMPLETION_REQUIRED");
    }
    await expectError(await read(uncategorizedDate, undefined, beforeMidnight), 403, "PUZZLE_COMPLETION_REQUIRED");
    expect((await read(uncategorizedDate)).status).toBe(200);
    const expected = {
      date: today, title: fixtureRecipe.title, imageUrl: "/fixture-target.svg",
      ingredientLabels: poolLabels, ingredientIconUrls: poolIconUrls,
      leaderboard: { registeredCount: 1, entries: [todayRank], myEntry: { ...todayRank, topIndex: 0 } },
    };
    const response = await read(today, todayCookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(expected);
    const failed = await read(today, failedCookie);
    expect(failed.status).toBe(200);
    const publicDetail = { ...expected, leaderboard: { ...expected.leaderboard, myEntry: null } };
    expect(await failed.json()).toEqual(publicDetail);

    const past = await read(today, undefined, new Date("2026-01-13T15:00:00.000Z"));
    expect(past.status).toBe(200);
    expect(await past.json()).toEqual(publicDetail);
  });
});
