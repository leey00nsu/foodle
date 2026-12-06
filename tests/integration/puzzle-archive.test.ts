import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ArchiveDetail } from "@/entities/puzzle/model/archive";
import { parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import { createDatabase } from "@/server/db/client";
import { dailyPuzzles, gameSessions, leaderboardEntries } from "@/server/db/schema";
import { handleGetArchiveDetail } from "@/server/puzzle-archive/archive-http";
import { getCookbookSnapshot, getPublishedDates } from "@/server/puzzle-archive/archive-service";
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
let todayPuzzleId: string;
let oldCookie: string;
let todayCookie: string;
let failedCookie: string;
let unfinishedCookie: string;
let draftCookie: string;
let futureCookie: string;

const oldRank = { rank: 1, nickname: "어제 셰프", attempts: 2, stars: 2 };
const todayRank = { rank: 1, nickname: "오늘 셰프", attempts: 1, stars: 3 };
const todaySecondRank = { rank: 2, nickname: "다음 셰프", attempts: 1, stars: 3 };
const todayEntries = [todayRank, todaySecondRank];
const slotLabels = ["흰밥", "소고기", "시금치", "고추장", "달걀"];
const poolLabels = ["흰밥", "소고기", "시금치"];
const poolIconUrls = ["/fixtures/ingredient-a.png", "/fixtures/ingredient-b.png", "/fixtures/ingredient-c.png"];

async function addSession(
  puzzleId: string, state: "success" | "failed" | "unfinished", rank?: typeof oldRank, updatedAt?: Date,
) {
  const token = randomUUID();
  const [session] = await db.insert(gameSessions).values({
    puzzleId,
    tokenHash: hashSessionToken(token),
    completed: state !== "unfinished",
    success: state === "success",
    attemptCount: rank?.attempts ?? (state === "failed" ? 3 : 1),
    stars: rank?.stars ?? (state === "failed" ? 0 : null),
    updatedAt,
  }).returning({ id: gameSessions.id });
  if (rank) await db.insert(leaderboardEntries).values({ sessionId: session.id, nickname: rank.nickname });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

function read(date: string, cookie?: string, now = afterMidnight) {
  const request = new Request(`http://foodle.test/api/puzzles/archive/${date}`, { headers: cookie ? { cookie } : {} });
  return handleGetArchiveDetail(request, db, date, now);
}

async function expectDetail(response: Response, expected: ArchiveDetail) {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toStrictEqual(expected);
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
  ({ id: todayPuzzleId } = await seedDailyPuzzle(db, today));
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
  }).where(eq(dailyPuzzles.id, todayPuzzleId));
  await db.update(dailyPuzzles).set({
    answerRecipe: { ...fixtureRecipe, title: "소고기 비빔밥" }, targetImageUrl: "/archive-cover.webp",
  }).where(eq(dailyPuzzles.id, rankedPuzzleId));
  await db.update(dailyPuzzles).set({
    internalMenuName: "uncatalogued-fixture", menuName: "특별한 지난 요리", menuNameEn: "Special Past Dish", answerRecipe: { ...fixtureRecipe, title: "특별한 지난 요리" },
  }).where(eq(dailyPuzzles.id, uncategorizedPuzzleId));
  await db.update(dailyPuzzles).set({ status: "draft" }).where(eq(dailyPuzzles.id, draftId));

  oldCookie = await addSession(rankedPuzzleId, "success", oldRank);
  await addSession(todayPuzzleId, "success", todaySecondRank, new Date("2026-01-12T15:02:00Z"));
  todayCookie = await addSession(todayPuzzleId, "success", todayRank, new Date("2026-01-12T15:01:00Z"));
  failedCookie = await addSession(todayPuzzleId, "failed");
  unfinishedCookie = await addSession(todayPuzzleId, "unfinished");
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
  it("lists past cookbook dishes newest first and exposes only the current published puzzle ID at KST midnight", async () => {
    const pastDishes = [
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
    ];
    expect(await getCookbookSnapshot(db, beforeMidnight)).toStrictEqual({
      date: uncategorizedDate, currentPuzzleId: uncategorizedPuzzleId, dishes: pastDishes.slice(1),
    });
    expect(await getCookbookSnapshot(db, afterMidnight)).toStrictEqual({
      date: today, currentPuzzleId: todayPuzzleId, dishes: pastDishes,
    });
    for (const date of ["2026-01-08", draftDate]) {
      expect(await getCookbookSnapshot(db, new Date(date + "T00:00:00Z"))).toStrictEqual({
        date, currentPuzzleId: null, dishes: [],
      });
    }
    expect((await getPublishedDates(db, beforeMidnight)).sort()).toEqual([rankedDate, emptyDate, uncategorizedDate]);
    expect((await getPublishedDates(db, afterMidnight)).sort()).toEqual([rankedDate, emptyDate, uncategorizedDate, today]);
  });

  it("returns labels only for legacy slot and pool puzzles, with an optional cookie-owned rank", async () => {
    const publicDetail = {
      date: rankedDate, title: "소고기 비빔밥", imageUrl: "/archive-cover.webp",
      ingredientLabels: slotLabels,
      leaderboard: { registeredCount: 1, entries: [oldRank], myEntry: null },
    };
    await expectDetail(await read(rankedDate), publicDetail);
    await expectDetail(await read(rankedDate, todayCookie), publicDetail);
    await expectDetail(await read(rankedDate, oldCookie), {
      ...publicDetail, leaderboard: { ...publicDetail.leaderboard, myEntry: { ...oldRank, topIndex: 0 } },
    });
    await expectDetail(await read(emptyDate), {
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

  it("returns only today's public rankings for anonymous, unfinished and other-puzzle sessions", async () => {
    for (const cookie of [undefined, oldCookie, unfinishedCookie]) {
      await expectDetail(await read(today, cookie), {
        date: today, locked: true,
        leaderboard: { registeredCount: 2, entries: todayEntries, myEntry: null },
      });
    }
    await expectDetail(await read(uncategorizedDate, undefined, beforeMidnight), {
      date: uncategorizedDate, locked: true,
      leaderboard: { registeredCount: 0, entries: [], myEntry: null },
    });
    await expectDetail(await read(uncategorizedDate), {
      date: uncategorizedDate, title: "특별한 지난 요리", imageUrl: "/fixture-target.svg",
      ingredientLabels: slotLabels,
      leaderboard: { registeredCount: 0, entries: [], myEntry: null },
    });
  });

  it("reveals the pixel recipe to completed sessions and after midnight with icons in label order", async () => {
    const publicDetail = {
      date: today, title: fixtureRecipe.title, imageUrl: "/fixture-target.svg",
      ingredientLabels: poolLabels, ingredientIconUrls: poolIconUrls,
      leaderboard: { registeredCount: 2, entries: todayEntries, myEntry: null },
    };
    await expectDetail(await read(today, todayCookie), {
      ...publicDetail, leaderboard: { ...publicDetail.leaderboard, myEntry: { ...todayRank, topIndex: 0 } },
    });
    await expectDetail(await read(today, failedCookie), publicDetail);
    await expectDetail(await read(today, undefined, new Date("2026-01-13T15:00:00.000Z")), publicDetail);
  });
});
