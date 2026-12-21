import { and, asc, eq, not, type SQL } from "drizzle-orm";

import { FIXTURE_TARGET_IMAGE_PATH } from "@/server/play/fixture-image";
import type {
  ArchivePlayResponse,
  CookResult,
  CookSelection,
  PendingCook,
  PlayMode,
  PuzzlePublicData,
  TodayPuzzleResponse,
} from "@/entities/puzzle/model/contracts";
import { MAX_ATTEMPTS, starsForSuccess } from "@/entities/puzzle/model/game-rules";
import { reconcilePuzzleReserve } from "@/server/authoring/reserve-publication";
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
  type ImageCache,
} from "@/server/db/schema";
import {
  getLeesfieldAssetHost, isLeesfieldAssetUrl, PRECOMPUTED_IMAGE_MODE,
} from "@/server/generation/image-profile";
import { resolveIngredientSelections } from "@/server/ingredient-pool";
import { archiveImagesReady } from "@/server/puzzle-archive/archive-images";
import { archivePublication } from "@/server/puzzle-archive/publication";
import { completedPuzzleRecipe, ingredientLabels, publicPuzzleOptions, publicPuzzleRecipe } from "@/server/public-puzzle-slots";
import { puzzleDisplayNames } from "@/server/puzzle-display-names";
import { hashSessionToken } from "@/server/session";
import { toKstDate } from "@/shared/lib/kst-date";

import { normalizeSelections, type CookInput } from "./cook-input";
import { GameError } from "./game-errors";
import { countImageUse, resolvePuzzleImageCatalogVersion, resolvePuzzleImagePrompt } from "./image-cache";
import { scoreSelections } from "./scoring";


function imageUnavailable() {
  return new GameError(
    "IMAGE_GENERATION_FAILED",
    "준비된 요리 이미지가 없습니다. 재료를 확인하고 다시 시도해 주세요.",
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
  playMode: PlayMode,
) {
  const attempts = await tx.query.cookAttempts.findMany({
    columns: { result: true },
    where: eq(cookAttempts.sessionId, sessionId),
  });
  const selected = new Set(selections.map(({ optionId }) => optionId));
  if (attempts.some(({ result }) => result.slots.some(({ optionId, correct }) => selected.has(optionId) !== correct))) {
    throw new GameError(
      playMode === "archive" ? "STALE_SELECTIONS" : "INVALID_REQUEST",
      "이전에 맞힌 재료는 유지하고 틀린 재료는 제외해 주세요.",
      { reloadToday: playMode === "daily" },
    );
  }
}

type Submission = {
  puzzle: DailyPuzzle;
  session: GameSession;
  submissionId: string;
};

function isStoredAsset(url: unknown): url is string {
  return isLeesfieldAssetUrl(url, getLeesfieldAssetHost());
}

function readyImage(cache: ImageCache | undefined): string | undefined {
  if (cache?.status === "ready" && cache.providerRequestId?.trim() && isStoredAsset(cache.imageUrl)) {
    return cache.imageUrl;
  }
}

async function findPending(tx: FoodleDatabase, sessionId: string, submissionId?: string) {
  const [row] = await tx.select({ pending: pendingCooks, cache: imageCache })
    .from(pendingCooks)
    .innerJoin(imageCache, eq(pendingCooks.cacheId, imageCache.id))
    .where(and(
      eq(pendingCooks.sessionId, sessionId),
      submissionId ? eq(pendingCooks.clientSubmissionId, submissionId) : not(pendingCooks.failed),
    ));
  return row;
}

function pendingImage(
  puzzle: DailyPuzzle,
  { pending, cache }: { pending: typeof pendingCooks.$inferSelect; cache: ImageCache },
) {
  if (!pending.failed && cache.puzzleId === puzzle.id && cache.generationId === pending.generationId &&
      resolvePuzzleImageCatalogVersion(puzzle)) {
    return readyImage(cache);
  }
}

async function failPending(tx: FoodleDatabase, id: string) {
  await tx.update(pendingCooks).set({ failed: true })
    .where(and(eq(pendingCooks.id, id), not(pendingCooks.failed)));
}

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
  { selections, dailyOnly }: { selections?: CookSelection[]; dailyOnly: boolean },
): Promise<CookResult | GameError | undefined> {
  const { puzzle, session, submissionId } = submission;
  const attempt = await tx.query.cookAttempts.findFirst({
    where: and(
      eq(cookAttempts.sessionId, session.id),
      eq(cookAttempts.clientSubmissionId, submissionId),
    ),
  });
  if (attempt) {
    const stored = { ...attempt.result, playMode: attempt.result.playMode ?? "daily" };
    if (dailyOnly && stored.playMode !== "daily") return undefined;
    checkReplaySelections(attempt.selections, selections);
    return stored.completed && puzzle.publicData.ingredientIcons && !stored.recipe?.distractors
      ? { ...stored, recipe: completedPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe) }
      : stored;
  }

  const row = await findPending(tx, session.id, submissionId);
  if (!row) return undefined;

  const { pending, cache } = row;
  checkReplaySelections(pending.selections, selections);
  const imageUrl = pendingImage(puzzle, row);
  if (!imageUrl || session.playMode !== "daily" || session.completed || session.attemptCount >= MAX_ATTEMPTS) {
    await failPending(tx, pending.id);
    return imageUnavailable();
  }

  const slots = scoreSelections(pending.selections, publicPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe));
  const result = await recordAttempt(tx, submission, pending.selections, slots, imageUrl, pending.submittedAt, "daily");
  await countImageUse(tx, cache.id);
  await tx.delete(pendingCooks).where(eq(pendingCooks.id, pending.id));
  return result;
}

async function recordAttempt(
  tx: FoodleDatabase,
  { puzzle, session, submissionId }: Submission,
  selections: CookSelection[],
  slots: CookResult["slots"],
  imageUrl: string,
  submittedAt: Date | null,
  playMode: PlayMode,
): Promise<CookResult> {
  const attemptNumber = session.attemptCount + 1;
  const success = slots.every((slot) => slot.correct);
  const completed = success || attemptNumber === MAX_ATTEMPTS;
  const stars = success ? starsForSuccess(attemptNumber) : completed ? 0 : null;
  const catalogMenu = success ? findCookbookMenu(puzzle.internalMenuName, puzzle) : undefined;
  const labels = puzzle.publicData.ingredientIcons ? ingredientLabels(puzzle.publicData) : undefined;
  const result: CookResult = {
    playMode,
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
    .set({ playMode, attemptCount: attemptNumber, completed, success, stars, updatedAt: new Date() })
    .where(eq(gameSessions.id, session.id));

  return result;
}

function sessionFilter(puzzleId: string, tokenHash: string) {
  return and(eq(gameSessions.puzzleId, puzzleId), eq(gameSessions.tokenHash, tokenHash));
}

async function getPuzzleProgress(
  database: FoodleDatabase,
  sessionToken: string,
  puzzleFilter: SQL | undefined,
  includeDisplayNames: boolean,
): Promise<Extract<ArchivePlayResponse, { status: "available" }> | undefined> {
  const rows = await database
    .select({
      puzzle: {
        id: dailyPuzzles.id,
        date: dailyPuzzles.puzzleDate,
        targetImageUrl: dailyPuzzles.targetImageUrl,
        publicData: dailyPuzzles.publicData,
        answerRecipe: dailyPuzzles.answerRecipe,
        internalMenuName: dailyPuzzles.internalMenuName,
        menuName: dailyPuzzles.menuName,
        menuNameEn: dailyPuzzles.menuNameEn,
        blueprint: dailyPuzzles.blueprint,
        blueprintVersion: dailyPuzzles.blueprintVersion,
        ingredientCatalogVersion: dailyPuzzles.ingredientCatalogVersion,
      },
      session: {
        playMode: gameSessions.playMode,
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
    .where(puzzleFilter)
    .orderBy(asc(cookAttempts.attemptNumber))
    .for("share", { of: dailyPuzzles });

  if (rows.length === 0) return undefined;

  const { puzzle, session, pending } = rows[0];
  const display = includeDisplayNames ? puzzleDisplayNames(puzzle) : undefined;
  const attempts = rows.flatMap(({ attempt }) => {
    if (!attempt) return [];
    const result = { ...attempt.result, playMode: attempt.result.playMode ?? "daily" };
    return [display?.attempt(result) ?? result];
  });
  const options = publicPuzzleOptions(puzzle.publicData);
  const recipe = session?.completed ? completedPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe) : undefined;
  const attemptsUsed = session?.attemptCount ?? 0;
  const catalogMenu = session?.completed && session.success
    ? attempts.find(({ success }) => success)?.catalogMenu ?? findCookbookMenu(puzzle.internalMenuName, puzzle) : undefined;

  return {
    status: "available" as const,
    puzzle: {
      id: puzzle.id,
      date: puzzle.date,
      targetImageUrl: puzzle.targetImageUrl,
      ...(display?.options(options) ?? options),
    },
    progress: {
      playMode: session?.playMode ?? "daily",
      attemptsUsed,
      remainingAttempts: MAX_ATTEMPTS - attemptsUsed,
      completed: session?.completed ?? false,
      success: session?.success ?? false,
      stars: session?.stars ?? null,
      attempts,
      ...(pending ? { pending: pendingResponse(puzzle.id, pending.submissionId) } : {}),
      ...(recipe && { recipe: display?.recipe(recipe) ?? recipe }),
      ...(catalogMenu ? { catalogMenu } : {}),
    },
  };
}

export async function getTodayPuzzle(
  database: FoodleDatabase,
  sessionToken: string,
  now?: Date,
  includeDisplayNames = false,
): Promise<TodayPuzzleResponse> {
  const date = toKstDate(now ?? new Date());
  const published = and(eq(dailyPuzzles.puzzleDate, date), eq(dailyPuzzles.status, "published"));
  const current = await getPuzzleProgress(database, sessionToken, published, includeDisplayNames);
  if (current) return current;
  if (await reconcilePuzzleReserve(database, date, now, "read")) {
    const assigned = await getPuzzleProgress(database, sessionToken, published, includeDisplayNames);
    if (assigned) return assigned;
  }
  return { status: "unavailable" };
}

export async function getArchivePuzzle(
  database: FoodleDatabase,
  sessionToken: string,
  date: string,
  now = new Date(),
  includeDisplayNames = false,
): Promise<ArchivePlayResponse> {
  return database.transaction(async (tx) => {
    const data = await getPuzzleProgress(tx, sessionToken, archivePublication(date, now), includeDisplayNames);
    if (!data) return { status: "unavailable" };
    if (data.progress.completed) return data;

    const puzzle = await tx.query.dailyPuzzles.findFirst({ where: eq(dailyPuzzles.id, data.puzzle.id) });
    return puzzle && await archiveImagesReady(tx, puzzle) ? data : { status: "not-ready" };
  });
}

export async function submitCook(
  database: FoodleDatabase,
  sessionToken: string,
  input: CookInput,
  now = new Date(),
  includeDisplayNames = false,
  archiveDate?: string,
): Promise<CookResult> {
  const tokenHash = hashSessionToken(sessionToken);
  const playMode = archiveDate === undefined ? "daily" : "archive";

  const result = await database.transaction(async (tx) => {
    const [puzzle] = await tx.select().from(dailyPuzzles).where(and(
      eq(dailyPuzzles.id, input.puzzleId),
      archiveDate === undefined ? undefined : archivePublication(archiveDate, now),
    )).for("share");
    if (!puzzle || puzzle.status !== "published") {
      throw new GameError("PUZZLE_NOT_FOUND", "문제를 찾을 수 없습니다.");
    }

    const isToday = puzzle.puzzleDate === toKstDate(now);
    if (isToday || playMode === "archive") {
      await tx.insert(gameSessions)
        .values({ puzzleId: puzzle.id, tokenHash })
        .onConflictDoNothing({ target: [gameSessions.puzzleId, gameSessions.tokenHash] });
    }

    const [session] = await tx.select().from(gameSessions)
      .where(sessionFilter(puzzle.id, tokenHash)).for("update");
    if (session) {
      const existing = await findSubmission(tx, { puzzle, session, submissionId: input.submissionId }, {
        selections: input.selections,
        dailyOnly: playMode === "daily",
      });
      if (existing) {
        return includeDisplayNames && !(existing instanceof GameError)
          ? puzzleDisplayNames(puzzle).attempt(existing)
          : existing;
      }
    }

    if (playMode === "daily" && (!isToday || session?.playMode === "archive")) {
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

    const active = await findPending(tx, session.id);
    if (active && pendingImage(puzzle, active)) {
      throw new GameError("COOK_PENDING", "진행 중인 제출을 먼저 확인해 주세요.");
    }

    if (playMode === "archive" && !(await archiveImagesReady(tx, puzzle))) {
      throw imageUnavailable();
    }

    if (puzzle.publicData.ingredientPool && session.attemptCount > 0) {
      await enforceIngredientHistory(tx, session.id, orderedSelections, playMode);
    }

    const submission = { puzzle, session, submissionId: input.submissionId };
    const slots = scoreSelections(orderedSelections, publicPuzzleRecipe(puzzle.publicData, puzzle.answerRecipe));
    const correct = slots.every(({ correct }) => correct);
    const precomputed = puzzle.imageMode === PRECOMPUTED_IMAGE_MODE;

    let imageUrl: string;
    let cacheId: string | undefined;
    if (!precomputed && correct) {
      if (!resolvePuzzleImageCatalogVersion(puzzle)) throw imageUnavailable();
      if (puzzle.blueprintVersion !== null || puzzle.blueprint !== null ||
          puzzle.combinationPromptVersion !== null || puzzle.combinationPrompts !== null) {
        const imagePrompt = resolvePuzzleImagePrompt(puzzle, orderedSelections);
        if (!imagePrompt || imagePrompt.prompt !== puzzle.generationPrompt) throw imageUnavailable();
      }
      if (puzzle.targetImageUrl !== FIXTURE_TARGET_IMAGE_PATH && !isStoredAsset(puzzle.targetImageUrl)) {
        throw imageUnavailable();
      }
      imageUrl = puzzle.targetImageUrl;
    } else {
      const imagePrompt = resolvePuzzleImagePrompt(puzzle, orderedSelections);
      if (!imagePrompt) throw imageUnavailable();
      const [cache] = await tx.select().from(imageCache)
        .where(and(eq(imageCache.puzzleId, puzzle.id), eq(imageCache.comboKey, imagePrompt.comboKey)))
        .for("update");
      const storedUrl = readyImage(cache);
      if (!cache || !storedUrl || (correct && storedUrl !== puzzle.targetImageUrl)) {
        throw imageUnavailable();
      }
      imageUrl = storedUrl;
      cacheId = cache.id;
    }

    if (active) await failPending(tx, active.pending.id);
    const attempt = await recordAttempt(tx, submission, orderedSelections, slots, imageUrl, now, playMode);
    if (cacheId) await countImageUse(tx, cacheId);
    return includeDisplayNames ? puzzleDisplayNames(puzzle).attempt(attempt) : attempt;
  });
  // Commit a legacy submission's failure before reporting it to the client.
  if (result instanceof GameError) throw result;
  return result;
}

export async function getCookStatus(
  database: FoodleDatabase,
  sessionToken: string,
  puzzleId: string,
  submissionId: string,
  includeDisplayNames = false,
  archive?: { date: string; now: Date },
): Promise<CookResult> {
  const tokenHash = hashSessionToken(sessionToken);
  const result = await database.transaction(async (tx) => {
    const [puzzle] = await tx.select().from(dailyPuzzles).where(and(
      eq(dailyPuzzles.id, puzzleId), archive && archivePublication(archive.date, archive.now),
    )).for("share");
    const [session] = puzzle ? await tx.select().from(gameSessions)
      .where(sessionFilter(puzzleId, tokenHash)).for("update") : [];
    const cook = puzzle && session && await findSubmission(tx, { puzzle, session, submissionId }, { dailyOnly: !archive });
    if (!cook) {
      throw new GameError("SUBMISSION_NOT_FOUND", "제출을 찾을 수 없습니다.");
    }
    return includeDisplayNames && !(cook instanceof GameError) && puzzle.status === "published"
      ? puzzleDisplayNames(puzzle).attempt(cook)
      : cook;
  });
  if (result instanceof GameError) throw result;
  return result;
}
