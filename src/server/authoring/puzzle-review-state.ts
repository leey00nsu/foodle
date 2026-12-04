import { eq } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzleReviews as reviews, dailyPuzzleReviewEvents as events } from "@/server/db/schema";

export function reviewDate(date: string) {
  return eq(reviews.puzzleDate, date);
}

export function getPuzzleReview(database: FoodleDatabase, date: string) {
  return database.query.dailyPuzzleReviews.findFirst({ where: reviewDate(date) });
}

export async function recordReviewEvent(
  tx: FoodleDatabase, puzzleDate: string, action: string, generationId: string | null, reason: string | null = null,
) {
  await tx.insert(events).values({ puzzleDate, action, generationId, success: reason === null, reason });
}

export const clearReviewLease = { leaseToken: null, leaseUntil: null };
