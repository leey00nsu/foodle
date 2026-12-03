import { and, desc, eq, exists, lt, lte, sql } from "drizzle-orm";

import type { ArchiveDetail, CookbookSnapshot } from "@/entities/puzzle";
import { findCookbookMenu } from "@/server/cookbook-catalog";
import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzles, gameSessions } from "@/server/db/schema";
import { getLeaderboard } from "@/server/leaderboard/leaderboard-service";
import { publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import { toKstDate } from "@/shared/lib/kst-date";

const published = eq(dailyPuzzles.status, "published");
const dishFields = {
  date: dailyPuzzles.puzzleDate,
  title: sql<string>`${dailyPuzzles.answerRecipe}->>'title'`,
  imageUrl: dailyPuzzles.targetImageUrl,
};

export async function getCookbookSnapshot(database: FoodleDatabase, now = new Date()): Promise<CookbookSnapshot> {
  const date = toKstDate(now);

  return database.transaction(async (tx) => {
    const rows = await tx.select({
      ...dishFields,
      puzzleId: dailyPuzzles.id,
      internalMenuName: dailyPuzzles.internalMenuName,
    })
      .from(dailyPuzzles)
      .where(and(published, lt(dailyPuzzles.puzzleDate, date)))
      .orderBy(desc(dailyPuzzles.puzzleDate));
    const [current] = await tx.select({ puzzleId: dailyPuzzles.id }).from(dailyPuzzles)
      .where(and(published, eq(dailyPuzzles.puzzleDate, date)));

    return {
      date,
      currentPuzzleId: current?.puzzleId ?? null,
      dishes: rows.map(({ internalMenuName, ...dish }) => ({
        ...dish,
        category: findCookbookMenu(internalMenuName, dish.title)?.category,
      })),
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function getPublishedDates(database: FoodleDatabase, now = new Date()) {
  const rows = await database.select({ date: dailyPuzzles.puzzleDate })
    .from(dailyPuzzles)
    .where(and(published, lte(dailyPuzzles.puzzleDate, toKstDate(now))));
  return rows.map(({ date }) => date);
}

export async function getArchiveDetail(
  database: FoodleDatabase, date: string, tokenHash: string | undefined, now: Date,
): Promise<ArchiveDetail | null> {
  const today = toKstDate(now);
  if (date > today) return null;

  // Read the dish, completion check and ranking from the same snapshot.
  return database.transaction(async (tx) => {
    const completedSession = tx.select({ id: gameSessions.id }).from(gameSessions).where(and(
      eq(gameSessions.puzzleId, dailyPuzzles.id),
      sql`${gameSessions.tokenHash} = ${tokenHash ?? null}`,
      eq(gameSessions.completed, true),
    ));
    const canReveal = date === today ? sql<boolean>`${exists(completedSession)}` : sql<boolean>`true`;
    const [access] = await tx.select({ id: dailyPuzzles.id, canReveal }).from(dailyPuzzles)
      .where(and(published, eq(dailyPuzzles.puzzleDate, date)));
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
    }).from(dailyPuzzles).where(eq(dailyPuzzles.id, access.id));
    if (!dish) return null;

    const { title, slots } = publicPuzzleRecipe(dish.publicData, dish.answerRecipe);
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
      ...(ingredientIconUrls && { ingredientIconUrls }),
      leaderboard: archiveLeaderboard,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
