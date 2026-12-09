import { and, asc, desc, eq, exists, lte, ne, sql } from "drizzle-orm";

import type { ArchiveDetail, CookbookDishCategory, CookbookSnapshot, EligiblePublication } from "@/entities/puzzle/model/archive";
import { MAX_ATTEMPTS } from "@/entities/puzzle/model/game-rules";
import { findCookbookMenu } from "@/server/cookbook-catalog";
import type { FoodleDatabase } from "@/server/db/client";
import { dailyMenuPlanRevisions, dailyPuzzleAuthoring, dailyPuzzles, gameSessions } from "@/server/db/schema";
import { getLeaderboard } from "@/server/leaderboard/leaderboard-service";
import { publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import { puzzleDisplayNames } from "@/server/puzzle-display-names";
import { blueprintCuisineCategories } from "@/shared/lib/blueprint-cuisine";
import { toKstDate } from "@/shared/lib/kst-date";

import { archiveImagesReady } from "./archive-images";
import { eligiblePublication } from "./publication";

const dishFields = {
  date: dailyPuzzles.puzzleDate,
  title: sql<string>`${dailyPuzzles.answerRecipe}->>'title'`,
  imageUrl: dailyPuzzles.targetImageUrl,
};

export async function getCookbookSnapshot(
  database: FoodleDatabase, now = new Date(), display?: { tokenHash?: string },
): Promise<CookbookSnapshot> {
  const date = toKstDate(now);

  const completedSession = display?.tokenHash && database.select({ id: gameSessions.id }).from(gameSessions).where(and(
    eq(gameSessions.puzzleId, dailyPuzzles.id),
    eq(gameSessions.tokenHash, display.tokenHash),
    eq(gameSessions.completed, true),
  ));
  const rows = await database.select({
    ...dishFields,
    ...(completedSession ? { completed: sql<boolean>`${exists(completedSession)}` } : {}),
    puzzleId: dailyPuzzles.id,
    internalMenuName: dailyPuzzles.internalMenuName,
    menuName: dailyPuzzles.menuName,
    menuNameEn: dailyPuzzles.menuNameEn,
    authoringCategory: sql<string | null>`${dailyPuzzleAuthoring.recipeSource}->>'category'`,
    revisionCategory: sql<string | null>`${dailyMenuPlanRevisions.source}->>'category'`,
  })
    .from(dailyPuzzles)
    .leftJoin(dailyPuzzleAuthoring, and(
      eq(dailyPuzzleAuthoring.puzzleDate, dailyPuzzles.puzzleDate),
      eq(dailyPuzzleAuthoring.puzzleId, dailyPuzzles.id),
      // An occupied job may have prepared a different dish before another puzzle took the date.
      ne(dailyPuzzleAuthoring.status, "occupied"),
    ))
    .leftJoin(dailyMenuPlanRevisions, and(
      eq(dailyMenuPlanRevisions.puzzleDate, dailyPuzzleAuthoring.puzzleDate),
      eq(dailyMenuPlanRevisions.revision, dailyPuzzleAuthoring.menuPlanRevision),
    ))
    .where(and(eligiblePublication, lte(dailyPuzzles.puzzleDate, date)))
    .orderBy(desc(dailyPuzzles.puzzleDate))
    .for("share", { of: dailyPuzzles });
  const current = rows.find((dish) => dish.date === date);

  function categoryFor(dish: typeof rows[number]): CookbookDishCategory {
    const { authoringCategory, revisionCategory, internalMenuName } = dish;
    return blueprintCuisineCategories.find((category) => category === authoringCategory)
      ?? blueprintCuisineCategories.find((category) => category === revisionCategory)
      ?? findCookbookMenu(internalMenuName, dish)?.category
      ?? "unclassified";
  }

  return {
    date,
    currentPuzzleId: current?.puzzleId ?? null,
    ...(current?.completed && {
      currentDishName: {
        puzzleId: current.puzzleId, title: current.menuName, titleEn: current.menuNameEn, category: categoryFor(current),
      },
    }),
    dishes: rows.filter((dish) => dish.date < date).map((dish) => ({
      puzzleId: dish.puzzleId, date: dish.date, title: display ? dish.menuName : dish.title, imageUrl: dish.imageUrl,
      ...(display && { titleEn: dish.menuNameEn }),
      category: categoryFor(dish),
    })),
  };
}

export async function getEligiblePublications(database: FoodleDatabase, now = new Date()): Promise<EligiblePublication[]> {
  return database.select({ puzzleId: dailyPuzzles.id, date: dailyPuzzles.puzzleDate })
    .from(dailyPuzzles)
    .where(and(eligiblePublication, lte(dailyPuzzles.puzzleDate, toKstDate(now))))
    .orderBy(asc(dailyPuzzles.puzzleDate))
    .for("share");
}

export async function getPublishedDates(database: FoodleDatabase, now = new Date()): Promise<string[]> {
  return (await getEligiblePublications(database, now)).map(({ date }) => date);
}

export async function getArchiveDetail(
  database: FoodleDatabase, date: string, tokenHash: string | undefined, now: Date, includeDisplayNames = false,
): Promise<ArchiveDetail | null> {
  const today = toKstDate(now);
  if (date > today) return null;

  // Wait for any overlapping hold before opening the published puzzle.
  return database.transaction(async (tx) => {
    const [dish] = await tx.select().from(dailyPuzzles)
      .where(and(eligiblePublication, eq(dailyPuzzles.puzzleDate, date)))
      .for("share");
    if (!dish) return null;

    const [session] = tokenHash ? await tx.select({
      completed: gameSessions.completed, attemptCount: gameSessions.attemptCount, playMode: gameSessions.playMode,
    }).from(gameSessions).where(and(eq(gameSessions.puzzleId, dish.id), eq(gameSessions.tokenHash, tokenHash))) : [];

    const leaderboard = await getLeaderboard(tx, date, tokenHash);
    if (!leaderboard) return null;
    const { stats, registeredCount, entries, myEntry } = leaderboard;
    const summary = { date, imageUrl: dish.targetImageUrl, stats, leaderboard: { registeredCount, entries, myEntry } };
    if (!session?.completed) {
      const locked = { ...summary, locked: true as const };
      return date === today ? locked : {
        ...locked,
        ready: await archiveImagesReady(tx, dish),
        remainingAttempts: MAX_ATTEMPTS - (session?.attemptCount ?? 0),
      };
    }

    const recipe = publicPuzzleRecipe(dish.publicData, dish.answerRecipe);
    const { title, titleEn, slots } = includeDisplayNames ? puzzleDisplayNames(dish).recipe(recipe) : recipe;
    const { ingredientIcons } = dish.publicData;
    const ingredientIconUrls = ingredientIcons && slots.map(({ optionId }) => {
      const url = ingredientIcons[optionId];
      if (!url) throw new Error("Pixel ingredient has no matching icon.");
      return url;
    });
    return {
      ...summary,
      title,
      playMode: session.playMode,
      ingredientLabels: slots.map(({ optionLabel }) => optionLabel),
      ...(includeDisplayNames && { titleEn, ingredientLabelsEn: slots.map(({ optionLabelEn }) => optionLabelEn ?? null) }),
      ...(ingredientIconUrls && { ingredientIconUrls }),
    };
  }, { isolationLevel: "read committed" });
}
