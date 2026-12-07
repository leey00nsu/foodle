import { and, desc, eq, exists, lte, ne, sql } from "drizzle-orm";

import type { ArchiveDetail, CookbookDishCategory, CookbookSnapshot } from "@/entities/puzzle/model/archive";
import { findCookbookMenu } from "@/server/cookbook-catalog";
import type { FoodleDatabase } from "@/server/db/client";
import { dailyMenuPlanRevisions, dailyPuzzleAuthoring, dailyPuzzles, gameSessions } from "@/server/db/schema";
import { getLeaderboard } from "@/server/leaderboard/leaderboard-service";
import { publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import { puzzleDisplayNames } from "@/server/puzzle-display-names";
import { blueprintCuisineCategories } from "@/shared/lib/blueprint-cuisine";
import { toKstDate } from "@/shared/lib/kst-date";

const published = eq(dailyPuzzles.status, "published");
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
    .where(and(published, lte(dailyPuzzles.puzzleDate, date)))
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

export async function getPublishedDates(database: FoodleDatabase, now = new Date()) {
  const rows = await database.select({ date: dailyPuzzles.puzzleDate })
    .from(dailyPuzzles)
    .where(and(published, lte(dailyPuzzles.puzzleDate, toKstDate(now))))
    .for("share");
  return rows.map(({ date }) => date);
}

export async function getArchiveDetail(
  database: FoodleDatabase, date: string, tokenHash: string | undefined, now: Date, includeDisplayNames = false,
): Promise<ArchiveDetail | null> {
  const today = toKstDate(now);
  if (date > today) return null;

  // Wait for any overlapping hold before opening the published puzzle.
  return database.transaction(async (tx) => {
    const completedSession = tx.select({ id: gameSessions.id }).from(gameSessions).where(and(
      eq(gameSessions.puzzleId, dailyPuzzles.id),
      sql`${gameSessions.tokenHash} = ${tokenHash ?? null}`,
      eq(gameSessions.completed, true),
    ));
    const canReveal = date === today ? sql<boolean>`${exists(completedSession)}` : sql<boolean>`true`;
    const [access] = await tx.select({ id: dailyPuzzles.id, canReveal }).from(dailyPuzzles)
      .where(and(published, eq(dailyPuzzles.puzzleDate, date)))
      .for("share");
    if (!access) return null;

    const leaderboard = await getLeaderboard(tx, date, tokenHash);
    if (!leaderboard) return null;
    const { registeredCount, entries, myEntry } = leaderboard;
    const archiveLeaderboard = { registeredCount, entries, myEntry };
    if (!access.canReveal) return { date, locked: true, leaderboard: archiveLeaderboard };

    const [dish] = await tx.select({
      imageUrl: dailyPuzzles.targetImageUrl,
      publicData: dailyPuzzles.publicData,
      answerRecipe: dailyPuzzles.answerRecipe,
      menuName: dailyPuzzles.menuName,
      menuNameEn: dailyPuzzles.menuNameEn,
      blueprint: dailyPuzzles.blueprint,
      blueprintVersion: dailyPuzzles.blueprintVersion,
      ingredientCatalogVersion: dailyPuzzles.ingredientCatalogVersion,
    }).from(dailyPuzzles).where(eq(dailyPuzzles.id, access.id));
    if (!dish) return null;

    const recipe = publicPuzzleRecipe(dish.publicData, dish.answerRecipe);
    const { title, titleEn, slots } = includeDisplayNames ? puzzleDisplayNames(dish).recipe(recipe) : recipe;
    const { ingredientIcons } = dish.publicData;
    const ingredientIconUrls = ingredientIcons && slots.map(({ optionId }) => {
      const url = ingredientIcons[optionId];
      if (!url) throw new Error("Pixel ingredient has no matching icon.");
      return url;
    });
    return {
      date,
      title,
      imageUrl: dish.imageUrl,
      ingredientLabels: slots.map(({ optionLabel }) => optionLabel),
      ...(includeDisplayNames && { titleEn, ingredientLabelsEn: slots.map(({ optionLabelEn }) => optionLabelEn ?? null) }),
      ...(ingredientIconUrls && { ingredientIconUrls }),
      leaderboard: archiveLeaderboard,
    };
  }, { isolationLevel: "read committed" });
}
