import { createHash } from "node:crypto";

import { and, count, desc, eq, lte } from "drizzle-orm";

import type { ResultFeedbackInput } from "@/entities/puzzle/model/result-feedback";
import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzles, gameSessions, resultFeedback } from "@/server/db/schema";
import { toKstDate } from "@/shared/lib/kst-date";

const FEEDBACK_ID_NAMESPACE = "foodle:result-feedback:v1\0";
const FEEDBACK_PAGE_SIZE = 20;

export async function saveResultFeedback(
  database: FoodleDatabase, tokenHash: string, input: ResultFeedbackInput, now = new Date(),
) {
  const { puzzleId, requestId, message } = input;
  return database.transaction(async (tx) => {
    // Match the puzzle-then-session lock order used by play, so eligibility stays valid through the insert.
    const [puzzle] = await tx.select({ id: dailyPuzzles.id })
      .from(dailyPuzzles)
      .where(and(
        eq(dailyPuzzles.id, puzzleId),
        eq(dailyPuzzles.status, "published"),
        lte(dailyPuzzles.puzzleDate, toKstDate(now)),
      ))
      .for("share");
    if (!puzzle) return false;

    const [session] = await tx.select({ id: gameSessions.id })
      .from(gameSessions)
      .where(and(
        eq(gameSessions.puzzleId, puzzle.id),
        eq(gameSessions.tokenHash, tokenHash),
        eq(gameSessions.completed, true),
      ))
      .for("share");
    if (!session) return false;

    const id = createHash("sha256")
      .update(FEEDBACK_ID_NAMESPACE)
      .update(session.id)
      .update(requestId.toLowerCase())
      .digest("hex");
    await tx.insert(resultFeedback)
      .values({ id, puzzleId: puzzle.id, message })
      .onConflictDoNothing({ target: resultFeedback.id });
    return true;
  });
}

// The calling admin page must require a valid admin session before querying.
export async function getResultFeedbackPage(database: FoodleDatabase, requestedPage = 1) {
  return database.transaction(async (tx) => {
    const [{ total }] = await tx.select({ total: count() }).from(resultFeedback);
    const pageCount = Math.max(1, Math.ceil(total / FEEDBACK_PAGE_SIZE));
    const page = Number.isSafeInteger(requestedPage) ? Math.min(Math.max(1, requestedPage), pageCount) : 1;
    const entries = await tx.select({
      id: resultFeedback.id,
      puzzleId: resultFeedback.puzzleId,
      puzzleDate: dailyPuzzles.puzzleDate,
      menuName: dailyPuzzles.menuName,
      menuNameEn: dailyPuzzles.menuNameEn,
      message: resultFeedback.message,
      receivedAt: resultFeedback.receivedAt,
    })
      .from(resultFeedback)
      .innerJoin(dailyPuzzles, eq(resultFeedback.puzzleId, dailyPuzzles.id))
      .orderBy(desc(resultFeedback.receivedAt), desc(resultFeedback.id))
      .limit(FEEDBACK_PAGE_SIZE)
      .offset((page - 1) * FEEDBACK_PAGE_SIZE);

    return { page, pageCount, entries };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
