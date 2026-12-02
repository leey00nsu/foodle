import { and, asc, eq, not } from "drizzle-orm";

import type {
  CookResponse,
  CookResult,
  CookSelection,
  PendingCook,
  PuzzlePublicData,
  TodayPuzzleResponse,
} from "@/entities/puzzle";
import { findCookbookMenu } from "@/server/cookbook-catalog";
import type { FoodleDatabase } from "@/server/db/client";
import {
  cookAttempts,
  dailyPuzzles,
  gameSessions,
  imageCache,
  pendingCooks,
  type DailyPuzzle,
  type GameSession,
} from "@/server/db/schema";
import {
  DEFAULT_LEESFIELD_ASSET_HOST, isLeesfieldAssetUrl, PRECOMPUTED_IMAGE_MODE,
} from "@/server/generation/image-profile";
import { resolveIngredientSelections } from "@/server/ingredient-pool";
import { completedPuzzleRecipe, ingredientLabels, publicPuzzleOptions, publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import { hashSessionToken } from "@/server/session";
import { toKstDate } from "@/shared/lib/kst-date";

import { normalizeSelections, type CookInput } from "./cook-input";
import { GameError } from "./game-errors";
import { reserveGeneration } from "./generation-limit";
import { advanceGeneration, countImageUse, getOrCreateImageCache, resolvePuzzleImagePrompt } from "./image-cache";
import { scoreSelections, starsForSuccess } from "./scoring";

const MAX_ATTEMPTS = 3;

function imageGenerationFailed() {
  return new GameError(
    "IMAGE_GENERATION_FAILED",
    "이미지를 만들지 못했습니다. 새 제출로 다시 시도해 주세요.",
  );
}

function selectionsMatch(left: CookSelection[], right: CookSelection[]): boolean {
  const stored = normalizeSelections(left);
  return left.length === right.length &&
    normalizeSelections(right).every(({ slotId, optionId }, index) =>
      stored[index].slotId === slotId && stored[index].optionId === optionId);
}

function orderValidSelections(
  selections: CookSelection[],
  publicData: PuzzlePublicData,
): CookSelection[] {
  if (publicData.ingredientPool) {
    const ingredients = resolveIngredientSelections(publicData.ingredientPool, selections);
    if (!ingredients) {
      throw new GameError("INVALID_REQUEST", "목록에서 서로 다른 재료를 세 개 선택해 주세요.");
    }
    return ingredients.map(({ id }) => ({ slotId: id, optionId: id }));
  }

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

async function enforceIngredientHistory(
  tx: FoodleDatabase,
  sessionId: string,
  selections: CookSelection[],
) {
  const attempts = await tx.query.cookAttempts.findMany({
    columns: { result: true },
    where: eq(cookAttempts.sessionId, sessionId),
  });
  const selected = new Set(selections.map(({ optionId }) => optionId));
  if (attempts.some(({ result }) => result.slots.some(({ optionId, correct }) => selected.has(optionId) !== correct))) {
    throw new GameError(
      "INVALID_REQUEST",
      "이전에 맞힌 재료는 유지하고 틀린 재료는 제외해 주세요.",
      { reloadToday: true },
    );
  }
}

type Submission = {
  puzzle: DailyPuzzle;
  session: GameSession;
  submissionId: string;
};

type ActiveSubmission = {
  cacheId: string;
  generationId: string;
  selections: CookSelection[];
};

function pendingResponse(puzzleId: string, submissionId: string): PendingCook {
  return { status: "pending", puzzleId, submissionId };
}

function checkReplaySelections(stored: CookSelection[], supplied?: CookSelection[]) {
  if (supplied && !selectionsMatch(stored, supplied)) {
    throw new GameError(
      "SUBMISSION_CONFLICT",
      "같은 제출 식별자가 다른 선택에 이미 사용되었습니다.",
    );
  }
}

async function findSubmission(
  tx: FoodleDatabase,
  submission: Submission,
  selections?: CookSelection[],
): Promise<CookResult | ActiveSubmission | undefined> {
  const { puzzle, session, submissionId } = submission;
  const attempt = await tx.query.cookAttempts.findFirst({
    where: and(
      eq(cookAttempts.sessionId, session.id),
      eq(cookAttempts.clientSubmissionId, submissionId),
    ),
  });
  if (attempt) {
    checkReplaySelections(attempt.selections, selections);
    return attempt.result.completed && puzzle.publicData.ingredientIcons && !attempt.result.recipe?.distractors
      ? { ...attempt.result, recipe: completedPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe) }
      : attempt.result;
  }

  const [row] = await tx.select({ pending: pendingCooks, cache: imageCache })
    .from(pendingCooks)
    .innerJoin(imageCache, eq(pendingCooks.cacheId, imageCache.id))
    .where(and(
      eq(pendingCooks.sessionId, session.id),
      eq(pendingCooks.clientSubmissionId, submissionId),
    ));
  if (!row) return undefined;

  const { pending, cache } = row;
  checkReplaySelections(pending.selections, selections);
  if (pending.failed || cache.status === "failed" || cache.generationId !== pending.generationId) {
    throw imageGenerationFailed();
  }
  if (cache.imageUrl !== null) {
    const slots = scoreSelections(pending.selections, publicPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe));
    const result = await recordAttempt(tx, submission, pending.selections, slots, cache.imageUrl, pending.submittedAt);
    await countImageUse(tx, cache.id);
    await tx.delete(pendingCooks).where(eq(pendingCooks.id, pending.id));
    return result;
  }

  return {
    cacheId: cache.id,
    generationId: pending.generationId,
    selections: pending.selections,
  };
}

async function recordAttempt(
  tx: FoodleDatabase,
  { puzzle, session, submissionId }: Submission,
  selections: CookSelection[],
  slots: CookResult["slots"],
  imageUrl: string,
  submittedAt: Date | null,
): Promise<CookResult> {
  const attemptNumber = session.attemptCount + 1;
  const success = slots.every((slot) => slot.correct);
  const completed = success || attemptNumber === MAX_ATTEMPTS;
  const stars = success ? starsForSuccess(attemptNumber) : completed ? 0 : null;
  const catalogMenu = success ? findCookbookMenu(puzzle.internalMenuName, puzzle.answerRecipe.title) : undefined;
  const labels = puzzle.publicData.ingredientIcons ? ingredientLabels(puzzle.publicData) : undefined;
  const result: CookResult = {
    puzzleId: puzzle.id,
    submissionId,
    attemptNumber,
    slots: labels ? slots.map((slot) => ({ ...slot, label: labels.get(slot.optionId) })) : slots,
    remainingAttempts: MAX_ATTEMPTS - attemptNumber,
    completed,
    success,
    stars,
    imageUrl,
    ...(completed ? { recipe: completedPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe) } : {}),
    ...(catalogMenu ? { catalogMenu } : {}),
  };

  await tx.insert(cookAttempts).values({
    sessionId: session.id,
    clientSubmissionId: submissionId,
    attemptNumber,
    selections: normalizeSelections(selections),
    result,
    submittedAt,
  });
  await tx.update(gameSessions)
    .set({ attemptCount: attemptNumber, completed, success, stars, updatedAt: new Date() })
    .where(eq(gameSessions.id, session.id));

  return result;
}

function sessionFilter(puzzleId: string, tokenHash: string) {
  return and(eq(gameSessions.puzzleId, puzzleId), eq(gameSessions.tokenHash, tokenHash));
}

export async function getTodayPuzzle(
  database: FoodleDatabase,
  sessionToken: string,
  now = new Date(),
): Promise<TodayPuzzleResponse> {
  const rows = await database
    .select({
      puzzle: {
        id: dailyPuzzles.id,
        date: dailyPuzzles.puzzleDate,
        targetImageUrl: dailyPuzzles.targetImageUrl,
        publicData: dailyPuzzles.publicData,
        answerRecipe: dailyPuzzles.answerRecipe,
        internalMenuName: dailyPuzzles.internalMenuName,
      },
      session: {
        attemptCount: gameSessions.attemptCount,
        completed: gameSessions.completed,
        success: gameSessions.success,
        stars: gameSessions.stars,
      },
      attempt: { result: cookAttempts.result },
      pending: { submissionId: pendingCooks.clientSubmissionId },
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
    .leftJoin(pendingCooks, and(
      eq(pendingCooks.sessionId, gameSessions.id),
      not(pendingCooks.failed),
    ))
    .where(and(
      eq(dailyPuzzles.puzzleDate, toKstDate(now)),
      eq(dailyPuzzles.status, "published"),
    ))
    .orderBy(asc(cookAttempts.attemptNumber));

  if (rows.length === 0) {
    return { status: "unavailable" as const };
  }

  const { puzzle, session, pending } = rows[0];
  const attempts = rows.flatMap(({ attempt }) => attempt ? [attempt.result] : []);
  const attemptsUsed = session?.attemptCount ?? 0;
  const catalogMenu = session?.completed && session.success
    ? findCookbookMenu(puzzle.internalMenuName, puzzle.answerRecipe.title) : undefined;

  return {
    status: "available" as const,
    puzzle: {
      id: puzzle.id,
      date: puzzle.date,
      targetImageUrl: puzzle.targetImageUrl,
      ...publicPuzzleOptions(puzzle.publicData),
    },
    progress: {
      attemptsUsed,
      remainingAttempts: MAX_ATTEMPTS - attemptsUsed,
      completed: session?.completed ?? false,
      success: session?.success ?? false,
      stars: session?.stars ?? null,
      attempts,
      ...(pending ? { pending: pendingResponse(puzzle.id, pending.submissionId) } : {}),
      ...(session?.completed ? { recipe: completedPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe) } : {}),
      ...(catalogMenu ? { catalogMenu } : {}),
    },
  };
}

export async function submitCook(
  database: FoodleDatabase,
  sessionToken: string,
  input: CookInput,
  now = new Date(),
  headers = new Headers(),
): Promise<CookResponse> {
  const tokenHash = hashSessionToken(sessionToken);

  return database.transaction(async (tx) => {
    const puzzle = await tx.query.dailyPuzzles.findFirst({
      where: eq(dailyPuzzles.id, input.puzzleId),
    });
    if (!puzzle) throw new GameError("PUZZLE_NOT_FOUND", "문제를 찾을 수 없습니다.");

    const isToday = puzzle.puzzleDate === toKstDate(now);
    if (isToday && puzzle.status === "published") {
      await tx.insert(gameSessions)
        .values({ puzzleId: puzzle.id, tokenHash })
        .onConflictDoNothing({ target: [gameSessions.puzzleId, gameSessions.tokenHash] });
    }

    const [session] = await tx.select().from(gameSessions)
      .where(sessionFilter(puzzle.id, tokenHash)).for("update");
    if (session) {
      const existing = await findSubmission(tx, { puzzle, session, submissionId: input.submissionId }, input.selections);
      if (existing) {
        return "cacheId" in existing ? pendingResponse(puzzle.id, input.submissionId) : existing;
      }
    }

    if (puzzle.status !== "published") {
      throw new GameError("PUZZLE_NOT_FOUND", "문제를 찾을 수 없습니다.");
    }
    if (!isToday) {
      throw new GameError(
        "PUZZLE_EXPIRED",
        "오늘의 문제가 바뀌었습니다. 새 문제를 불러와 주세요.",
        { reloadToday: true },
      );
    }
    if (!session) throw new Error("게임 세션을 만들 수 없습니다.");

    const orderedSelections = orderValidSelections(input.selections, puzzle.publicData);
    if (session.completed || session.attemptCount >= MAX_ATTEMPTS) {
      throw new GameError("GAME_COMPLETED", "이미 종료된 게임입니다.");
    }

    const active = await tx.query.pendingCooks.findFirst({
      columns: { id: true },
      where: and(eq(pendingCooks.sessionId, session.id), not(pendingCooks.failed)),
    });
    if (active) throw new GameError("COOK_PENDING", "진행 중인 제출을 먼저 확인해 주세요.");

    if (puzzle.publicData.ingredientPool && session.attemptCount > 0) {
      await enforceIngredientHistory(tx, session.id, orderedSelections);
    }

    const submission = { puzzle, session, submissionId: input.submissionId };
    const slots = scoreSelections(orderedSelections, publicPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe));
    if (puzzle.imageMode === PRECOMPUTED_IMAGE_MODE) {
      const imagePrompt = resolvePuzzleImagePrompt(puzzle, orderedSelections);
      if (!imagePrompt) throw imageGenerationFailed();
      const [cache] = await tx.select().from(imageCache)
        .where(and(eq(imageCache.puzzleId, puzzle.id), eq(imageCache.comboKey, imagePrompt.comboKey))).for("update");
      const assetHost = process.env.LEESFIELD_ASSET_HOST || DEFAULT_LEESFIELD_ASSET_HOST;
      if (cache?.status !== "ready" || !cache.providerRequestId?.trim() ||
          !isLeesfieldAssetUrl(cache.imageUrl, assetHost) ||
          (slots.every(({ correct }) => correct) && cache.imageUrl !== puzzle.targetImageUrl)) {
        throw imageGenerationFailed();
      }
      const result = await recordAttempt(tx, submission, orderedSelections, slots, cache.imageUrl, now);
      await countImageUse(tx, cache.id);
      return result;
    }

    if (slots.every(({ correct }) => correct)) {
      if (puzzle.blueprintVersion !== null || puzzle.blueprint !== null ||
          puzzle.combinationPromptVersion !== null || puzzle.combinationPrompts !== null) {
        const imagePrompt = resolvePuzzleImagePrompt(puzzle, orderedSelections);
        if (!imagePrompt || imagePrompt.prompt !== puzzle.generationPrompt) throw imageGenerationFailed();
      }
      return recordAttempt(tx, submission, orderedSelections, slots, puzzle.targetImageUrl, now);
    }

    const imagePrompt = resolvePuzzleImagePrompt(puzzle, orderedSelections);
    if (!imagePrompt) throw imageGenerationFailed();
    const { cache, isNewGeneration } = await getOrCreateImageCache(tx, puzzle.id, imagePrompt.comboKey);
    if (cache.imageUrl !== null) {
      const result = await recordAttempt(tx, submission, orderedSelections, slots, cache.imageUrl, now);
      await countImageUse(tx, cache.id);
      return result;
    }

    if (isNewGeneration) await reserveGeneration(tx, headers, now);
    await tx.insert(pendingCooks).values({
      sessionId: session.id,
      clientSubmissionId: input.submissionId,
      selections: orderedSelections,
      cacheId: cache.id,
      generationId: cache.generationId,
      submittedAt: now,
    });
    return pendingResponse(puzzle.id, input.submissionId);
  });
}

export async function getCookStatus(
  database: FoodleDatabase,
  sessionToken: string,
  puzzleId: string,
  submissionId: string,
): Promise<CookResponse> {
  const tokenHash = hashSessionToken(sessionToken);
  const inspect = () => database.transaction(async (tx) => {
    const [session] = await tx.select().from(gameSessions)
      .where(sessionFilter(puzzleId, tokenHash)).for("update");
    const puzzle = session && await tx.query.dailyPuzzles.findFirst({
      where: eq(dailyPuzzles.id, puzzleId),
    });
    const cook = puzzle && await findSubmission(tx, { puzzle, session, submissionId });
    if (!puzzle || !cook) {
      throw new GameError("SUBMISSION_NOT_FOUND", "제출을 찾을 수 없습니다.");
    }
    return { puzzle, cook };
  });

  const { puzzle, cook } = await inspect();
  if (!("cacheId" in cook)) return cook;

  if (puzzle.imageMode === PRECOMPUTED_IMAGE_MODE) throw imageGenerationFailed();
  await advanceGeneration(database, { id: cook.cacheId, generationId: cook.generationId }, puzzle, cook.selections);
  const latest = await inspect();
  return "cacheId" in latest.cook ? pendingResponse(puzzleId, submissionId) : latest.cook;
}
