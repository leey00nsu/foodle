import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ArchiveDetail } from "@/entities/puzzle/model/archive";
import { PUZZLE_DISPLAY_NAMES_HEADER, type CookSelection } from "@/entities/puzzle/model/contracts";
import { cookbookCards } from "@/_pages/cookbook/cookbook-cards";
import type { CompletedRecord } from "@/features/chef-history/model/history";
import { parseAuthoredRecipe } from "@/server/authoring/recipe-contract";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { DAILY_IMAGE_OUTPUT, LEGACY_DAILY_IMAGE_OUTPUT } from "@/server/generation/image-profile";
import { createDatabase } from "@/server/db/client";
import { dailyMenuPlanRevisions, dailyMenuPlans, dailyPuzzleAuthoring, dailyPuzzles, gameSessions, leaderboardEntries } from "@/server/db/schema";
import { getLeaderboard, registerForLeaderboard } from "@/server/leaderboard/leaderboard-service";
import { handleCookRequest, handleCookStatus } from "@/server/play/cook-http";
import { handleArchivePlayRequest, handleTodayPuzzleRequest } from "@/server/play/today-http";
import { handleGetArchiveDetail } from "@/server/puzzle-archive/archive-http";
import { getCookbookSnapshot, getEligiblePublications, getPublishedDates } from "@/server/puzzle-archive/archive-service";
import { hashSessionToken, playScopeForSession, SESSION_COOKIE_NAME } from "@/server/session";

import { fixtureGenerationOutput, fixtureOptionPrompts, fixturePublicData, fixtureRecipe, seedDailyPuzzle } from "../../scripts/seed-data";
import { threeSlotPayload, threeSlotSource } from "../fixtures/authored-puzzle";
import { seedArchivePuzzle } from "../fixtures/archive-puzzle";
import { versionedPuzzle } from "../fixtures/versioned-puzzle";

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
const emptyLeaderboard = { registeredCount: 0, entries: [], myEntry: null };
const emptyStats = { completed: 0, successRate: null, distribution: { firstTry: 0, secondTry: 0, thirdTry: 0, failed: 0 } };
const firstTryStats = { completed: 1, successRate: 100, distribution: { ...emptyStats.distribution, firstTry: 1 } };
const rankedStats = { completed: 1, successRate: 100, distribution: { ...emptyStats.distribution, secondTry: 1 } };
const todayStats = { completed: 3, successRate: 66.7, distribution: { firstTry: 2, secondTry: 0, thirdTry: 0, failed: 1 } };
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

function read(date: string, cookie?: string, now = afterMidnight, includeDisplayNames = false) {
  const request = new Request(`http://foodle.test/api/puzzles/archive/${date}`, {
    headers: {
      ...(cookie && { cookie }),
      ...(includeDisplayNames && { [PUZZLE_DISPLAY_NAMES_HEADER]: "1" }),
    },
  });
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

  await db.update(dailyPuzzles).set({ generationOutput: DAILY_IMAGE_OUTPUT });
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

  it("reveals a completed slot recipe and keeps unfinished published recipes private", async () => {
    const publicDetail = {
      date: rankedDate, title: "소고기 비빔밥", imageUrl: "/archive-cover.webp",
      playMode: "daily" as const, ingredientLabels: slotLabels,
      stats: rankedStats,
      leaderboard: { registeredCount: 1, entries: [oldRank], myEntry: null },
    };
    for (const cookie of [undefined, todayCookie]) {
      await expectDetail(await read(rankedDate, cookie), {
        date: rankedDate, locked: true, imageUrl: publicDetail.imageUrl, ready: false, remainingAttempts: 3,
        stats: publicDetail.stats, leaderboard: publicDetail.leaderboard,
      });
    }
    await expectDetail(await read(rankedDate, oldCookie), {
      ...publicDetail, leaderboard: { ...publicDetail.leaderboard, myEntry: { ...oldRank, topIndex: 0 } },
    });
    await expectDetail(await read(emptyDate), {
      date: emptyDate, locked: true, imageUrl: "/fixture-target.svg", ready: false, remainingAttempts: 3,
      stats: emptyStats, leaderboard: emptyLeaderboard,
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

  it("returns only the selected date’s public rankings and completion stats", async () => {
    for (const cookie of [undefined, oldCookie, unfinishedCookie]) {
      await expectDetail(await read(today, cookie), {
        date: today, locked: true, imageUrl: todayImage,
        stats: todayStats, leaderboard: { registeredCount: 2, entries: todayEntries, myEntry: null },
      });
    }
    await expectDetail(await read(uncategorizedDate, undefined, beforeMidnight), {
      date: uncategorizedDate, locked: true, imageUrl: "/fixture-target.svg",
      stats: emptyStats, leaderboard: emptyLeaderboard,
    });
    await expectDetail(await read(uncategorizedDate), {
      date: uncategorizedDate, locked: true, imageUrl: "/fixture-target.svg", ready: false, remainingAttempts: 3,
      stats: emptyStats, leaderboard: emptyLeaderboard,
    });
  });

  it("reveals the pixel recipe to completed sessions with icons in label order", async () => {
    const publicDetail = {
      date: today, title: fixtureRecipe.title, imageUrl: todayImage,
      playMode: "daily" as const, ingredientLabels: poolLabels, ingredientIconUrls: poolIconUrls,
      stats: todayStats, leaderboard: { registeredCount: 2, entries: todayEntries, myEntry: null },
    };
    await expectDetail(await read(today, todayCookie), {
      ...publicDetail, leaderboard: { ...publicDetail.leaderboard, myEntry: { ...todayRank, topIndex: 0 } },
    });
    await expectDetail(await read(today, failedCookie), publicDetail);
    const tomorrow = new Date("2026-01-13T15:00:00.000Z");
    await expectDetail(await read(today, failedCookie, tomorrow), publicDetail);
    await expectDetail(await read(today, undefined, tomorrow), {
      date: today, locked: true, imageUrl: todayImage, ready: false, remainingAttempts: 3,
      stats: publicDetail.stats, leaderboard: publicDetail.leaderboard,
    });
  });

  it("keeps both archived catalog revisions stable across activation and gates their bilingual tags at KST midnight", async () => {
    const summary = { stats: firstTryStats, leaderboard: emptyLeaderboard };
    const fixtures = await Promise.all((["v1", "v2"] as const).map(async (revision, index) => {
      const date = `2026-01-${17 + index}`;
      const { puzzle, answers } = versionedPuzzle(revision, date, `/versioned-target-${revision}.webp`);
      const [{ id }] = await db.insert(dailyPuzzles).values({ ...puzzle, generationOutput: DAILY_IMAGE_OUTPUT }).returning({ id: dailyPuzzles.id });
      return {
        id, date, puzzle, answers,
        completed: await addSession(id, "success"),
        unfinished: await addSession(id, "unfinished"),
        today: new Date(date + "T00:00:00Z"),
      };
    }));
    const afterBoth = new Date("2026-01-18T15:00:00Z");
    try {
      for (const active of ["static-ingredients-v1", "static-ingredients-v2", "static-ingredients-v1"]) {
        vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", active);
        for (const { date, puzzle, answers, completed, unfinished, today } of fixtures) {
          for (const cookie of [undefined, unfinished, todayCookie]) {
            await expectDetail(await read(date, cookie, today, true), {
              date, locked: true, imageUrl: puzzle.targetImageUrl, ...summary,
            });
          }
          const detail = {
            date, title: puzzle.menuName, titleEn: puzzle.menuNameEn, imageUrl: puzzle.targetImageUrl, ...summary, playMode: "daily" as const,
            ingredientLabels: answers.map(({ label }) => label),
            ingredientLabelsEn: answers.map(({ labelEn }) => labelEn),
            ingredientIconUrls: answers.map(({ iconUrl }) => iconUrl),
          };
          await expectDetail(await read(date, completed, today, true), detail);
          await expectDetail(await read(date, completed, afterBoth, true), detail);
          await expectDetail(await read(date, undefined, afterBoth, true), {
            date, locked: true, imageUrl: puzzle.targetImageUrl, ready: false, remainingAttempts: 3, ...summary,
          });
          await expectDetail(await read(date, completed, today), {
            date, title: puzzle.answerRecipe.title, imageUrl: detail.imageUrl, ...summary, playMode: "daily",
            ingredientLabels: detail.ingredientLabels, ingredientIconUrls: detail.ingredientIconUrls,
          });
        }
      }

      const { id, date, completed, puzzle, answers, today } = fixtures[1];
      await pool.query("update daily_puzzles set ingredient_catalog_version = 'future-catalog' where id = $1", [id]);
      await expectDetail(await read(date, undefined, today, true), {
        date, locked: true, imageUrl: puzzle.targetImageUrl, ...summary,
      });
      await expectDetail(await read(date, completed, today, true), {
        date, title: puzzle.menuName, titleEn: puzzle.menuNameEn, imageUrl: puzzle.targetImageUrl, ...summary, playMode: "daily" as const,
        ingredientLabels: answers.map(({ label }) => label),
        ingredientLabelsEn: [null, null, null],
        ingredientIconUrls: answers.map(({ iconUrl }) => iconUrl),
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

function play(date: string, now: Date, cookie?: string) {
  return handleArchivePlayRequest(new Request(`http://foodle.test/api/puzzles/archive/${date}/play`, {
    headers: cookie ? { cookie } : undefined,
  }), db, date, now);
}

function cook(
  puzzleId: string, selections: CookSelection[], now: Date,
  { date, cookie, scope, submissionId = randomUUID() }: {
    date?: string; cookie?: string; scope?: string; submissionId?: string;
  },
) {
  return handleCookRequest(new Request(date === undefined ? "http://foodle.test/api/cook" :
    `http://foodle.test/api/puzzles/archive/${date}/cook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie && { cookie }),
      ...(scope && { [PLAY_SCOPE_HEADER]: scope }),
    },
    body: JSON.stringify({ puzzleId, submissionId, selections }),
  }), db, now, date);
}

function cookStatus(puzzleId: string, submissionId: string, cookie: string, now: Date, date?: string) {
  const query = new URLSearchParams({ puzzleId, ...(date !== undefined && { date }) });
  return handleCookStatus(new Request(`http://foodle.test/api/cook/${submissionId}?${query}`, {
    headers: { cookie },
  }), db, submissionId, now);
}

function tokenIn(cookie: string) {
  return cookie.slice(SESSION_COOKIE_NAME.length + 1);
}

async function expectCookError(response: Response, code: string, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({ error: { code } });
}

describe("archive eligibility and scoring at KST midnight", () => {
  it("applies stored dimensions everywhere and requires all stored combinations before grading", async () => {
    const now = new Date("2026-03-10T15:00:00Z");
    const complete = await seedArchivePuzzle(db, "2026-03-04");
    const missing = await seedArchivePuzzle(db, "2026-03-07", { complete: false });
    const daily = await seedArchivePuzzle(db, "2026-03-11");
    const bad = [
      ["2026-03-03", LEGACY_DAILY_IMAGE_OUTPUT, "published"],
      ["2026-03-05", sql`'{"width":512,"height":256}'::jsonb`, "published"],
      ["2026-03-06", null, "published"],
      ["2026-03-08", DAILY_IMAGE_OUTPUT, "draft"],
      ["2026-03-12", DAILY_IMAGE_OUTPUT, "published"],
    ] as const;
    const rejected = await Promise.all(bad.map(async ([date, generationOutput, status]) => {
      const { puzzle } = versionedPuzzle("v2", date, complete.targetImageUrl);
      const [{ id }] = await db.insert(dailyPuzzles).values({ ...puzzle, generationOutput, status }).returning();
      return { date, id };
    }));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const eligible = [complete, missing, daily].map(({ date, puzzleId }) => ({ date, puzzleId }));
      expect((await getEligiblePublications(db, now)).filter(({ date }) => date.startsWith("2026-03"))).toEqual(eligible);
      expect((await getPublishedDates(db, now)).filter((date) => date.startsWith("2026-03"))).toEqual(
        eligible.map(({ date }) => date),
      );
      const snapshot = await getCookbookSnapshot(db, now);
      expect(snapshot.currentPuzzleId).toBe(daily.puzzleId);
      expect(snapshot.dishes.filter(({ date }) => date.startsWith("2026-03")).map(({ puzzleId }) => puzzleId))
        .toEqual([missing.puzzleId, complete.puzzleId]);

      const ready = await play(complete.date, now);
      const cookie = ready.headers.get("set-cookie")!.split(";", 1)[0];
      const scope = ready.headers.get(PLAY_SCOPE_HEADER)!;
      expect(ready.status).toBe(200);
      expect(ready.headers.get("cache-control")).toBe("private, no-store");
      expect(ready.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=lax/i);
      expect(scope).toBe(playScopeForSession(tokenIn(cookie)));
      const body = await ready.json();
      expect(body).toMatchObject({
        status: "available", puzzle: { id: complete.puzzleId, date: complete.date, targetImageUrl: complete.targetImageUrl },
        progress: { completed: false, remainingAttempts: 3, attempts: [] },
      });
      expect(body.puzzle.ingredients).toStrictEqual(expect.arrayContaining(
        complete.ingredients.map(({ id, iconUrl, label }) => ({ id, iconUrl, labelLength: label.replaceAll(" ", "").length })),
      ));
      expect(JSON.stringify(body)).not.toMatch(/private|Catalog Test Dish|answerRecipe|recipe/);
      await expectDetail(await read(complete.date, cookie, now, true), {
        date: complete.date, locked: true, imageUrl: complete.targetImageUrl, ready: true, remainingAttempts: 3,
        stats: emptyStats, leaderboard: emptyLeaderboard,
      });

      for (const { date, id } of rejected) {
        await expectError(await read(date, cookie, now), 404, "PUZZLE_UNAVAILABLE");
        const unavailable = await play(date, now, cookie);
        expect(unavailable.status).toBe(404);
        expect(await unavailable.json()).toEqual({ status: "unavailable" });
        await expectCookError(await cook(id, complete.correct, now, { date, cookie }), "PUZZLE_NOT_FOUND", 404);
      }
      expect((await play(daily.date, now, cookie)).status).toBe(404);
      await expectCookError(await cook(daily.puzzleId, daily.correct, now, { date: daily.date, cookie }), "PUZZLE_NOT_FOUND", 404);
      const todayResponse = await handleTodayPuzzleRequest(new Request("http://foodle.test/api/puzzles/today", {
        headers: { cookie },
      }), db, now);
      expect(await todayResponse.json()).toMatchObject({
        status: "available", puzzle: { id: daily.puzzleId, targetImageUrl: daily.targetImageUrl },
      });
      await expectDetail(await read(daily.date, cookie, now, true), {
        date: daily.date, locked: true, imageUrl: daily.targetImageUrl, stats: emptyStats, leaderboard: emptyLeaderboard,
      });

      for (const date of ["2026-02-30", "0000-01-01", "2026-3-04"]) {
        await expectError(await play(date, now, cookie), 400, "INVALID_DATE");
        await expectCookError(await cook(complete.puzzleId, complete.correct, now, { date, cookie }), "INVALID_DATE", 400);
        await expectCookError(await cookStatus(complete.puzzleId, randomUUID(), cookie, now, date), "INVALID_DATE", 400);
      }
      await expectCookError(await cook(complete.puzzleId, complete.correct, now, {
        date: missing.date, cookie, scope,
      }), "PUZZLE_NOT_FOUND", 404);
      for (const badCookie of [undefined, `${SESSION_COOKIE_NAME}=${randomUUID()}`, `${SESSION_COOKIE_NAME}=`]) {
        await expectCookError(await cook(complete.puzzleId, complete.correct, now, {
          date: complete.date, cookie: badCookie, scope,
        }), "SESSION_REQUIRED", 428);
      }

      await expectDetail(await read(missing.date, cookie, now), {
        date: missing.date, locked: true, imageUrl: missing.targetImageUrl, ready: false, remainingAttempts: 3,
        stats: emptyStats, leaderboard: emptyLeaderboard,
      });
      expect(await (await play(missing.date, now, cookie)).json()).toEqual({ status: "not-ready" });
      await expectCookError(await cook(missing.puzzleId, missing.correct, now, {
        date: missing.date, cookie, scope,
      }), "IMAGE_GENERATION_FAILED", 502);
      await pool.query("update daily_puzzles set target_image_url = $1 where id = $2", [complete.wrongImageUrl, complete.puzzleId]);
      expect(await (await play(complete.date, now, cookie)).json()).toEqual({ status: "not-ready" });
      await expectCookError(await cook(complete.puzzleId, complete.correct, now, {
        date: complete.date, cookie, scope,
      }), "IMAGE_GENERATION_FAILED", 502);
      expect((await pool.query("select id from game_sessions where token_hash = $1", [hashSessionToken(tokenIn(cookie))])).rows)
        .toEqual([]);
      expect((await pool.query("select sum(use_count)::int as uses from image_cache where puzzle_id = any($1::uuid[])",
        [[complete.puzzleId, missing.puzzleId]])).rows).toEqual([{ uses: 0 }]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("serializes daily recovery at midnight, keeps daily rankings, and records archive success and failure once", async () => {
    const date = "2026-04-10";
    const nextDate = "2026-04-11";
    const before = new Date("2026-04-10T14:59:59.999Z");
    const after = new Date("2026-04-10T15:00:00.000Z");
    const archive = await seedArchivePuzzle(db, date);
    const newDaily = await seedArchivePuzzle(db, nextDate);
    const { puzzleId, correct, wrong, wrongKey, targetImageUrl, wrongImageUrl } = archive;

    const rankedCookie = await addSession(puzzleId, "success", oldRank);
    const currentCookie = await addSession(newDaily.puzzleId, "success", todayRank);
    const token = randomUUID();
    const cookie = `${SESSION_COOKIE_NAME}=${token}`;
    const ownerHash = hashSessionToken(token);
    const addPending = async (tokenHash: string, selections: CookSelection[], comboKey: string) => {
      const [session] = await db.insert(gameSessions).values({ puzzleId, tokenHash }).returning();
      const pendingId = randomUUID();
      await pool.query(`
        insert into pending_cooks (session_id, client_submission_id, selections, cache_id, generation_id, submitted_at)
        select $1, $2, $3, id, generation_id, $4 from image_cache where puzzle_id = $5 and combo_key = $6
      `, [session.id, pendingId, JSON.stringify(selections), before, puzzleId, comboKey]);
      return { session, pendingId };
    };
    const { session, pendingId } = await addPending(ownerHash, wrong, wrongKey);

    const leaderboardSnapshot = () => Promise.all([
      getLeaderboard(db, date, hashSessionToken(tokenIn(rankedCookie))),
      getLeaderboard(db, nextDate, hashSessionToken(tokenIn(currentCookie))),
      pool.query("select session_id, nickname, registered_at from leaderboard_entries order by session_id").then(({ rows }) => rows),
    ]);
    const [originalRankings, nextRankings, registrations] = await leaderboardSnapshot();
    const originalPublicRankings = { registeredCount: 1, entries: [oldRank], myEntry: null };
    await expectDetail(await read(date, cookie, before), {
      date, locked: true, imageUrl: targetImageUrl, stats: rankedStats, leaderboard: originalPublicRankings,
    });
    await expectDetail(await read(date, cookie, after), {
      date, locked: true, imageUrl: targetImageUrl, ready: true, remainingAttempts: 3,
      stats: rankedStats, leaderboard: originalPublicRankings,
    });
    expect((await play(date, before, cookie)).status).toBe(404);
    const opened = await play(date, after, cookie);
    expect(await opened.json()).toMatchObject({
      puzzle: { id: puzzleId, date },
      progress: { attemptsUsed: 0, pending: { submissionId: pendingId }, playMode: "daily" },
    });
    await expectCookError(await cook(puzzleId, correct, after, { cookie }), "PUZZLE_EXPIRED", 409);
    const submissionId = randomUUID();
    const newCook = () => cook(puzzleId, correct, after, { date, cookie, submissionId });
    await expectCookError(await newCook(), "COOK_PENDING", 409);
    const [recovery, competing] = await Promise.all([cookStatus(puzzleId, pendingId, cookie, after, date), newCook()]);
    expect(recovery.status).toBe(200);
    const dailyResult = await recovery.json();
    expect(dailyResult).toMatchObject({ playMode: "daily", attemptNumber: 1, remainingAttempts: 2, imageUrl: wrongImageUrl });
    if (competing.status !== 200) await expectCookError(competing, "COOK_PENDING", 409);
    const [first, second] = await Promise.all([newCook(), newCook()]);
    expect([first.status, second.status]).toEqual([200, 200]);
    const result = await first.json();
    expect(await second.json()).toEqual(result);
    expect(result).toMatchObject({
      playMode: "archive", puzzleId, submissionId, attemptNumber: 2, remainingAttempts: 1, completed: true,
      success: true, stars: 2, imageUrl: targetImageUrl,
    });
    expect(await (await cookStatus(puzzleId, pendingId, cookie, after)).json()).toEqual(dailyResult);
    expect(await (await cookStatus(puzzleId, submissionId, cookie, after, date)).json()).toEqual(result);
    for (const status of [
      cookStatus(puzzleId, submissionId, cookie, after),
      cookStatus(puzzleId, submissionId, cookie, after, nextDate),
      cookStatus(puzzleId, submissionId, rankedCookie, after, date),
    ]) await expectCookError(await status, "SUBMISSION_NOT_FOUND", 404);
    await expectCookError(await cook(puzzleId, wrong, after, { date, cookie, submissionId }), "SUBMISSION_CONFLICT", 409);
    await expectCookError(await cook(puzzleId, correct, after, { date, cookie }), "GAME_COMPLETED", 409);
    await expectCookError(await cook(puzzleId, correct, after, { date, cookie: rankedCookie }), "GAME_COMPLETED", 409);
    expect(await (await play(date, after, cookie)).json()).toMatchObject({
      progress: { playMode: "archive", completed: true, attempts: [dailyResult, result], recipe: result.recipe },
    });
    expect(await (await read(date, cookie, after, true)).json()).toMatchObject({
      titleEn: "Catalog Test Dish", playMode: "archive", imageUrl: targetImageUrl,
    });
    expect(await (await read(date, undefined, after, true)).json()).not.toHaveProperty("ingredientLabels");
    expect((await pool.query(`
      select s.attempt_count, s.play_mode, a.attempt_number, a.submitted_at, a.result->>'playMode' as attempt_mode
      from game_sessions s join cook_attempts a on a.session_id = s.id where s.id = $1 order by a.attempt_number
    `, [session.id])).rows).toEqual([
      { attempt_count: 2, play_mode: "archive", attempt_number: 1, attempt_mode: "daily", submitted_at: before },
      { attempt_count: 2, play_mode: "archive", attempt_number: 2, attempt_mode: "archive", submitted_at: after },
    ]);
    expect((await pool.query("select id from pending_cooks where session_id = $1", [session.id])).rows).toEqual([]);
    expect(await registerForLeaderboard(db, date, puzzleId, ownerHash, "Late")).toBe("REGISTRATION_INELIGIBLE");
    await db.insert(leaderboardEntries).values({ sessionId: session.id, nickname: "Late fixture" });
    const statsAfterWin = { completed: 2, successRate: 100, distribution: { ...rankedStats.distribution, secondTry: 2 } };
    expect(await getLeaderboard(db, date, ownerHash)).toStrictEqual({
      date, stats: statsAfterWin, ...originalPublicRankings,
    });
    expect(await getLeaderboard(db, date, hashSessionToken(tokenIn(rankedCookie)))).toStrictEqual({
      ...originalRankings, stats: statsAfterWin,
    });
    await pool.query("delete from leaderboard_entries where session_id = $1", [session.id]);

    const failureCookie = `${SESSION_COOKIE_NAME}=${randomUUID()}`;
    for (const offset of [3, 6, 9]) {
      const selections = archive.ingredients.slice(offset, offset + 3).map(({ id }) => ({ slotId: id, optionId: id }));
      const response = await cook(puzzleId, selections, after, { date, cookie: failureCookie });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        playMode: "archive", attemptNumber: offset / 3, completed: offset === 9, success: false, stars: offset === 9 ? 0 : null,
      });
      if (offset === 3) {
        await expectCookError(
          await cook(puzzleId, selections, after, { date, cookie: failureCookie }), "STALE_SELECTIONS", 409,
        );
        expect(await (await play(date, after, failureCookie)).json()).toMatchObject({
          progress: { attemptsUsed: 1, remainingAttempts: 2, playMode: "archive" },
        });
        await expectDetail(await read(date, failureCookie, after), {
          date, locked: true, imageUrl: targetImageUrl, ready: true, remainingAttempts: 2,
          stats: statsAfterWin, leaderboard: originalPublicRankings,
        });
      }
    }
    const mixedStats = { completed: 3, successRate: 66.7, distribution: { firstTry: 0, secondTry: 2, thirdTry: 0, failed: 1 } };
    expect(await leaderboardSnapshot()).toStrictEqual([{ ...originalRankings, stats: mixedStats }, nextRankings, registrations]);
    await expectDetail(await read(date, undefined, after, true), {
      date, locked: true, imageUrl: targetImageUrl, ready: true, remainingAttempts: 3,
      stats: mixedStats, leaderboard: originalPublicRankings,
    });
    expect(await (await read(date, failureCookie, after)).json()).toMatchObject({
      playMode: "archive", ingredientLabels: expect.any(Array), stats: mixedStats, leaderboard: originalPublicRankings,
    });
    await expectDetail(await read(nextDate, undefined, after), {
      date: nextDate, locked: true, imageUrl: newDaily.targetImageUrl, stats: firstTryStats,
      leaderboard: { registeredCount: 1, entries: [todayRank], myEntry: null },
    });
    expect(await (await play(date, after, rankedCookie)).json()).toMatchObject({ progress: { completed: true, playMode: "daily" } });

    const winningToken = randomUUID();
    const winningCookie = `${SESSION_COOKIE_NAME}=${winningToken}`;
    const winning = await addPending(hashSessionToken(winningToken), correct, archive.correctKey);
    await expectCookError(await cook(puzzleId, correct, after, { date, cookie: winningCookie }), "COOK_PENDING", 409);
    const winningRecovery = await cookStatus(puzzleId, winning.pendingId, winningCookie, after, date);
    expect(await winningRecovery.json()).toMatchObject({ completed: true, success: true, playMode: "daily", attemptNumber: 1 });
    await expectCookError(await cook(puzzleId, correct, after, { date, cookie: winningCookie }), "GAME_COMPLETED", 409);
    expect(await (await play(date, after, winningCookie)).json()).toMatchObject({
      progress: { completed: true, playMode: "daily", attemptsUsed: 1 },
    });
    expect((await pool.query("select submitted_at from cook_attempts where session_id = $1", [winning.session.id])).rows)
      .toEqual([{ submitted_at: before }]);
    expect((await getLeaderboard(db, date))?.stats).toStrictEqual({
      completed: 4, successRate: 75, distribution: { ...mixedStats.distribution, firstTry: 1 },
    });

    // After archive writes stop, the mode-aware readers still preserve both kinds of rows.
    const past = await getCookbookSnapshot(db, after);
    expect(past.dishes.filter((dish) => dish.puzzleId === puzzleId)).toHaveLength(1);
    expect((await pool.query("select distinct play_mode from game_sessions where puzzle_id = $1 order by play_mode", [puzzleId])).rows)
      .toEqual([{ play_mode: "archive" }, { play_mode: "daily" }]);
  });
});
