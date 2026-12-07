import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { ArchiveDetail } from "@/entities/puzzle/model/archive";
import { cookbookCards } from "@/_pages/cookbook/cookbook-cards";
import type { CompletedRecord } from "@/features/chef-history/model/history";
import { parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import { createDatabase } from "@/server/db/client";
import { dailyMenuPlanRevisions, dailyMenuPlans, dailyPuzzleAuthoring, dailyPuzzles, gameSessions, leaderboardEntries } from "@/server/db/schema";
import { handleGetArchiveDetail } from "@/server/puzzle-archive/archive-http";
import { getCookbookSnapshot, getPublishedDates } from "@/server/puzzle-archive/archive-service";
import { hashSessionToken, SESSION_COOKIE_NAME } from "@/server/session";

import { fixtureGenerationOutput, fixtureOptionPrompts, fixturePublicData, fixtureRecipe, seedDailyPuzzle } from "../../scripts/seed-data";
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
const todayName = { menuName: "오늘의 검증 요리", menuNameEn: "Verified Daily Dish" };
const todayImage = "/private-today.webp";
const extraDishes = [
  { date: "2026-01-07", title: "다른 지역 요리", titleEn: "Regional Dish", category: "other" },
  { date: "2026-01-06", title: "팥빙수", titleEn: "Patbingsu", category: "dessert" },
  { date: "2026-01-05", title: "일본 요리", titleEn: "Japanese Dish", category: "japanese" },
  { date: "2026-01-04", title: fixtureRecipe.title, titleEn: "Beef Bibimbap", category: "korean" },
] as const;
const extraIds = new Map<string, string>();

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

const storedCategory = (category: string) => sql`jsonb_build_object('category', ${category}::text)`;

async function addAuthoring(
  date: string, puzzleId: string, category: string, revision?: number, status: "published" | "occupied" = "published",
) {
  await db.insert(dailyPuzzleAuthoring).values({
    puzzleDate: date, puzzleId, status, recipeSource: storedCategory(category), menuPlanRevision: revision,
    openaiModel: "fixture", generationModel: "fixture", generationSeed: 1, generationOutput: fixtureGenerationOutput,
    recipe: {
      publicData: fixturePublicData, answerRecipe: fixtureRecipe, optionPrompts: fixtureOptionPrompts, generationPrompt: "fixture",
    },
    startBody: "{}", providerRequestId: "archive-fixture",
    adminPublishedAt: status === "published" ? afterMidnight : null, deadlineAt: afterMidnight,
  });
}

async function addSelection(date: string, selectedCategory: string, currentCategory: string) {
  await db.insert(dailyMenuPlans).values({ puzzleDate: date, revision: 2 });
  await db.insert(dailyMenuPlanRevisions).values([selectedCategory, currentCategory].map((category, index) => ({
    puzzleDate: date, revision: index + 1, selectedBy: "direct" as const, menuId: `fixture-${category}`,
    menuName: "편성 요리", menuNameEn: "Planned Dish", source: storedCategory(category),
  })));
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
  for (const { date, title, titleEn, category } of extraDishes) {
    const { id } = await seedDailyPuzzle(db, date);
    extraIds.set(date, id);
    await db.update(dailyPuzzles).set({
      internalMenuName: category === "korean" ? "fixture-beef-bibimbap" : `legacy-${category}`,
      menuName: title, menuNameEn: titleEn, answerRecipe: { ...fixtureRecipe, title },
    }).where(eq(dailyPuzzles.id, id));
    if (category === "other" || category === "japanese") await addAuthoring(date, id, category);
    if (category === "korean") await addAuthoring(date, id, "western", undefined, "occupied");
  }
  await addSelection(rankedDate, "japanese", "dessert");
  await addAuthoring(rankedDate, rankedPuzzleId, "western", 1);
  await addSelection(emptyDate, "chinese", "western");
  await addAuthoring(emptyDate, emptyPuzzleId, "obsolete", 1);
  await addSelection(uncategorizedDate, "dessert", "japanese");
  await addAuthoring(uncategorizedDate, draftId, "mexican", 1);
  await addAuthoring(today, todayPuzzleId, "vietnamese");
  await addAuthoring(future, futureId, "mexican");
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
    ...todayName, targetImageUrl: todayImage,
    publicData: { ...poolRecipe.publicData, ingredientIcons }, answerRecipe: poolRecipe.answerRecipe,
  }).where(eq(dailyPuzzles.id, todayPuzzleId));
  await db.update(dailyPuzzles).set({
    menuName: "미래의 검증 요리", menuNameEn: "Private Future Dish", targetImageUrl: "/private-future.webp",
  }).where(eq(dailyPuzzles.id, futureId));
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
        puzzleId: uncategorizedPuzzleId, category: "unclassified",
      },
      {
        date: emptyDate, title: fixtureRecipe.title, imageUrl: "/fixture-target.svg",
        puzzleId: emptyPuzzleId, category: "chinese",
      },
      {
        date: rankedDate, title: "소고기 비빔밥", imageUrl: "/archive-cover.webp",
        puzzleId: rankedPuzzleId, category: "western",
      },
      ...extraDishes.map(({ date, title, category }) => ({
        date, title, category, imageUrl: "/fixture-target.svg", puzzleId: extraIds.get(date),
      })),
    ];
    expect(await getCookbookSnapshot(db, beforeMidnight)).toStrictEqual({
      date: uncategorizedDate, currentPuzzleId: uncategorizedPuzzleId, dishes: pastDishes.slice(1),
    });
    expect(await getCookbookSnapshot(db, afterMidnight)).toStrictEqual({
      date: today, currentPuzzleId: todayPuzzleId, dishes: pastDishes,
    });
    expect(await getCookbookSnapshot(db, new Date("2026-01-03T00:00:00Z"))).toStrictEqual({
      date: "2026-01-03", currentPuzzleId: null, dishes: [],
    });
    expect(await getCookbookSnapshot(db, new Date(draftDate + "T00:00:00Z"))).toStrictEqual({
      date: draftDate, currentPuzzleId: null, dishes: pastDishes.slice(3),
    });
    const dates = [...extraIds.keys()].reverse().concat(rankedDate, emptyDate, uncategorizedDate);
    expect((await getPublishedDates(db, beforeMidnight)).sort()).toEqual(dates);
    expect((await getPublishedDates(db, afterMidnight)).sort()).toEqual([...dates, today]);
  });

  it("gates today's cookbook metadata by the completed session and releases the dish at the next KST midnight", async () => {
    function snapshot(now: Date, cookie?: string) {
      return getCookbookSnapshot(db, now, { tokenHash: cookie && hashSessionToken(cookie.split("=")[1]) });
    }

    const publicSnapshot = await snapshot(afterMidnight);
    expect(publicSnapshot.dishes.map(({ puzzleId, category }) => [puzzleId, category])).toEqual([
      [uncategorizedPuzzleId, "unclassified"],
      [emptyPuzzleId, "chinese"],
      [rankedPuzzleId, "western"],
      [extraIds.get("2026-01-07"), "other"],
      [extraIds.get("2026-01-06"), "dessert"],
      [extraIds.get("2026-01-05"), "japanese"],
      [extraIds.get("2026-01-04"), "korean"],
    ]);
    for (const cookie of [undefined, unfinishedCookie, oldCookie, futureCookie]) {
      const raw = await snapshot(afterMidnight, cookie);
      expect(raw).toStrictEqual({ date: today, currentPuzzleId: todayPuzzleId, dishes: publicSnapshot.dishes });
      expect(JSON.stringify(raw)).not.toMatch(/Verified Daily Dish|vietnamese|private-today|Private Future Dish|mexican|private-future/);
    }
    expect(await snapshot(beforeMidnight, todayCookie)).toStrictEqual(await snapshot(beforeMidnight));
    for (const cookie of [todayCookie, failedCookie]) {
      expect(await snapshot(afterMidnight, cookie)).toStrictEqual({
        ...publicSnapshot,
        currentDishName: {
          puzzleId: todayPuzzleId, title: todayName.menuName, titleEn: todayName.menuNameEn, category: "vietnamese",
        },
      });
    }

    const nextMidnight = new Date("2026-01-13T15:00:00.000Z");
    const nextSnapshot = await snapshot(nextMidnight);
    expect(nextSnapshot.dishes[0]).toStrictEqual({
      puzzleId: todayPuzzleId, date: today, title: todayName.menuName, titleEn: todayName.menuNameEn,
      imageUrl: todayImage, category: "vietnamese",
    });
    const records: CompletedRecord[] = [
      { puzzleId: rankedPuzzleId, date: rankedDate, title: "로컬 제목", imageUrl: "/local.webp", success: true, attempts: 2, stars: 2 },
      { puzzleId: todayPuzzleId, date: today, title: "로컬 제목", imageUrl: "/local.webp", success: false, attempts: 3, stars: 0 },
    ];
    const { personal, past } = cookbookCards(nextSnapshot, { today: future, records });
    expect(personal.map(({ puzzleId, stars, category }) => [puzzleId, stars, category])).toEqual([
      [todayPuzzleId, 0, "vietnamese"], [rankedPuzzleId, 2, "western"],
    ]);
    expect(past.map(({ stars }) => stars)).toEqual([0, null, null, 2, null, null, null, null]);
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
      date: today, title: fixtureRecipe.title, imageUrl: todayImage,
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
