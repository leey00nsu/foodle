import { and, asc, eq } from "drizzle-orm";

import type { FoodleDatabase } from "@/db/client";
import { cookAttempts, dailyPuzzles, gameSessions } from "@/db/schema";
import type { CookInput } from "@/lib/cook-input";
import { normalizeSelections } from "@/lib/cook-input";
import type { CookResult, CookSelection, PuzzlePublicData } from "@/lib/contracts";
import { GameError } from "@/lib/game-errors";
import { toKstDate } from "@/lib/kst-date";
import { scoreSelections, starsForSuccess } from "@/lib/scoring";
import { hashSessionToken } from "@/lib/session";

const MAX_ATTEMPTS = 3;

function selectionsMatch(left: CookSelection[], right: CookSelection[]): boolean {
  const optionsBySlot = new Map(left.map(({ slotId, optionId }) => [slotId, optionId]));
  return left.length === right.length &&
    right.every(({ slotId, optionId }) => optionsBySlot.get(slotId) === optionId);
}

function orderValidSelections(
  selections: CookSelection[],
  publicData: PuzzlePublicData,
): CookSelection[] {
  const selectionBySlot = new Map(
    selections.map((selection) => [selection.slotId, selection]),
  );
  const ordered = publicData.slots.flatMap((slot) => {
    const selection = selectionBySlot.get(slot.id);
    return selection && slot.options.some((option) => option.id === selection.optionId)
      ? [selection]
      : [];
  });
  if (ordered.length !== publicData.slots.length || ordered.length !== selections.length) {
    throw new GameError(
      "INVALID_REQUEST",
      "모든 슬롯에서 허용된 후보를 하나씩 선택해 주세요.",
    );
  }
  return ordered;
}

async function findExistingAttempt(
  database: FoodleDatabase,
  sessionId: string,
  submissionId: string,
) {
  return database.query.cookAttempts.findFirst({
    where: and(
      eq(cookAttempts.sessionId, sessionId),
      eq(cookAttempts.clientSubmissionId, submissionId),
    ),
  });
}

function resolveExistingAttempt(
  existing: Awaited<ReturnType<typeof findExistingAttempt>>,
  selections: CookSelection[],
): CookResult | undefined {
  if (!existing) {
    return undefined;
  }
  if (!selectionsMatch(existing.selections, selections)) {
    throw new GameError(
      "SUBMISSION_CONFLICT",
      "같은 제출 식별자가 다른 선택에 이미 사용되었습니다.",
    );
  }
  return existing.result;
}

export async function getTodayPuzzle(
  database: FoodleDatabase,
  sessionToken: string,
  now = new Date(),
) {
  const rows = await database
    .select({
      puzzle: {
        id: dailyPuzzles.id,
        date: dailyPuzzles.puzzleDate,
        targetImageUrl: dailyPuzzles.targetImageUrl,
        publicData: dailyPuzzles.publicData,
        answerRecipe: dailyPuzzles.answerRecipe,
      },
      session: {
        attemptCount: gameSessions.attemptCount,
        completed: gameSessions.completed,
        success: gameSessions.success,
        stars: gameSessions.stars,
      },
      attempt: { result: cookAttempts.result },
    })
    .from(dailyPuzzles)
    .leftJoin(
      gameSessions,
      and(
        eq(gameSessions.puzzleId, dailyPuzzles.id),
        eq(gameSessions.tokenHash, hashSessionToken(sessionToken)),
      ),
    )
    .leftJoin(cookAttempts, eq(cookAttempts.sessionId, gameSessions.id))
    .where(and(
      eq(dailyPuzzles.puzzleDate, toKstDate(now)),
      eq(dailyPuzzles.status, "published"),
    ))
    .orderBy(asc(cookAttempts.attemptNumber));

  if (rows.length === 0) {
    return { status: "unavailable" as const };
  }

  const { puzzle, session } = rows[0];
  const attempts = rows.flatMap(({ attempt }) => attempt ? [attempt.result] : []);
  const attemptsUsed = session?.attemptCount ?? 0;

  return {
    status: "available" as const,
    puzzle: {
      id: puzzle.id,
      date: puzzle.date,
      targetImageUrl: puzzle.targetImageUrl,
      slots: puzzle.publicData.slots.map(({ id, label, options }) => ({
        id,
        label,
        options: options.map(({ id, label }) => ({ id, label })),
      })),
    },
    progress: {
      attemptsUsed,
      remainingAttempts: MAX_ATTEMPTS - attemptsUsed,
      completed: session?.completed ?? false,
      success: session?.success ?? false,
      stars: session?.stars ?? null,
      attempts,
      ...(session?.completed ? { recipe: puzzle.answerRecipe } : {}),
    },
  };
}

export async function submitCook(
  database: FoodleDatabase,
  sessionToken: string,
  input: CookInput,
  now = new Date(),
): Promise<CookResult> {
  const tokenHash = hashSessionToken(sessionToken);
  const selections = normalizeSelections(input.selections);

  return database.transaction(async (tx) => {
    const puzzle = await tx.query.dailyPuzzles.findFirst({
      where: eq(dailyPuzzles.id, input.puzzleId),
    });

    if (!puzzle || puzzle.status !== "published") {
      throw new GameError("PUZZLE_NOT_FOUND", "문제를 찾을 수 없습니다.");
    }

    const sessionFilter = and(
      eq(gameSessions.puzzleId, puzzle.id),
      eq(gameSessions.tokenHash, tokenHash),
    );
    const existingSession = await tx.query.gameSessions.findFirst({ where: sessionFilter });

    if (existingSession) {
      const replay = resolveExistingAttempt(
        await findExistingAttempt(tx, existingSession.id, input.submissionId),
        selections,
      );
      if (replay) {
        return replay;
      }
    }

    if (puzzle.puzzleDate !== toKstDate(now)) {
      throw new GameError(
        "PUZZLE_EXPIRED",
        "오늘의 문제가 바뀌었습니다. 새 문제를 불러와 주세요.",
        { reloadToday: true },
      );
    }

    const orderedSelections = orderValidSelections(selections, puzzle.publicData);

    if (!existingSession) {
      await tx
        .insert(gameSessions)
        .values({ puzzleId: puzzle.id, tokenHash })
        .onConflictDoNothing({
          target: [gameSessions.puzzleId, gameSessions.tokenHash],
        });
    }

    const [session] = await tx.select().from(gameSessions).where(sessionFilter).for("update");

    if (!session) {
      throw new Error("게임 세션을 만들 수 없습니다.");
    }

    const replay = resolveExistingAttempt(
      await findExistingAttempt(tx, session.id, input.submissionId),
      selections,
    );
    if (replay) {
      return replay;
    }

    if (session.completed || session.attemptCount >= MAX_ATTEMPTS) {
      throw new GameError("GAME_COMPLETED", "이미 종료된 게임입니다.");
    }

    const attemptNumber = session.attemptCount + 1;
    const slots = scoreSelections(orderedSelections, puzzle.answerRecipe);
    const success = slots.every((slot) => slot.correct);
    const completed = success || attemptNumber === MAX_ATTEMPTS;
    const stars = success ? starsForSuccess(attemptNumber) : completed ? 0 : null;
    const result: CookResult = {
      puzzleId: puzzle.id,
      submissionId: input.submissionId,
      attemptNumber,
      slots,
      remainingAttempts: MAX_ATTEMPTS - attemptNumber,
      completed,
      success,
      stars,
      ...(completed ? { recipe: puzzle.answerRecipe } : {}),
    };

    await tx.insert(cookAttempts).values({
      sessionId: session.id,
      clientSubmissionId: input.submissionId,
      attemptNumber,
      selections,
      result,
    });
    await tx
      .update(gameSessions)
      .set({
        attemptCount: attemptNumber,
        completed,
        success,
        stars,
        updatedAt: new Date(),
      })
      .where(eq(gameSessions.id, session.id));

    return result;
  });
}
