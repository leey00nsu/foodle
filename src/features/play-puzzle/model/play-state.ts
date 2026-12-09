import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import type {
  CookResult,
  CookSelection,
  DailyPuzzle,
  PuzzleProgress,
  TodayPuzzle,
} from "@/entities/puzzle/model/contracts";

type Recovery = {
  submissionId: string;
  selections?: CookSelection[];
};

export type Draft = {
  selections: CookSelection[];
  recovery?: Recovery;
};

type CookRequest = {
  method: "POST" | "GET";
  lookupOnly?: boolean;
};

export type CookFailure =
  | { kind: "image-unavailable"; messageKey: "imageUnavailable" | "imageUnavailableReselect"; retryWithSelections: boolean }
  | { kind: "uncertain"; messageKey: "uncertain" }
  | { kind: "request"; messageKey: "invalidSelections" | "submissionMissing" };

export type PlaySession = Draft & {
  progress: PuzzleProgress;
  request?: CookRequest;
  attemptResultId?: string;
  error?: CookFailure;
};

const RECOVERY_ID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export function isSubmissionId(value: unknown): value is string {
  return typeof value === "string" && RECOVERY_ID.test(value);
}

export function requiredSelectionCount(puzzle: DailyPuzzle): number {
  return puzzle.ingredients ? INGREDIENT_SELECTION_COUNT : puzzle.slots.length;
}

function validSelections(puzzle: DailyPuzzle, entries: unknown): CookSelection[] {
  if (!Array.isArray(entries)) return [];

  if (puzzle.ingredients) {
    return puzzle.ingredients.flatMap(({ id }) =>
      entries.some((entry) => entry?.slotId === id && entry.optionId === id)
        ? [{ slotId: id, optionId: id }]
        : [],
    );
  }

  return puzzle.slots.flatMap((slot) => {
    const choice = entries.find((entry) => entry?.slotId === slot.id
      && slot.options.some(({ id }) => id === entry.optionId));
    return choice ? [{ slotId: slot.id, optionId: choice.optionId }] : [];
  });
}

export function parseDraft(puzzle: DailyPuzzle, value: unknown): Draft {
  if (!value || typeof value !== "object") return { selections: [] };
  const { selections, recovery } = value as Partial<Draft>;
  const count = requiredSelectionCount(puzzle);
  const submitted = validSelections(puzzle, recovery?.selections);
  const canResend = submitted.length === count
    && (!puzzle.ingredients || recovery?.selections?.length === count);

  return {
    selections: validSelections(puzzle, selections).slice(0, count),
    ...(isSubmissionId(recovery?.submissionId)
      ? {
        recovery: {
          submissionId: recovery.submissionId,
          selections: canResend ? submitted : undefined,
        },
      }
      : {}),
  };
}

export function correctSelections(puzzle: DailyPuzzle, progress: PuzzleProgress): CookSelection[] {
  const matched = progress.attempts.flatMap(({ slots }) => slots.filter(({ correct }) => correct));
  return validSelections(puzzle, matched);
}

export function missedIngredientIds(progress: PuzzleProgress): Set<string> {
  return new Set(progress.attempts.flatMap(({ slots }) =>
    slots.filter(({ correct }) => !correct).map(({ optionId }) => optionId),
  ));
}

export function withLockedSelections(
  puzzle: DailyPuzzle,
  progress: PuzzleProgress,
  draft: CookSelection[],
): CookSelection[] {
  const locked = correctSelections(puzzle, progress);
  if (!puzzle.ingredients) return validSelections(puzzle, [...locked, ...draft]);

  const missed = missedIngredientIds(progress);
  const open = validSelections(puzzle, draft).filter(({ optionId }) =>
    !missed.has(optionId) && !locked.some((selection) => selection.optionId === optionId),
  );
  return [...locked, ...open.slice(0, Math.max(0, INGREDIENT_SELECTION_COUNT - locked.length))];
}

export function chooseIngredients(puzzle: DailyPuzzle, session: PlaySession, ids: string[]): PlaySession {
  if (!puzzle.ingredients || session.progress.completed || session.recovery || session.attemptResultId
    || ids.length > INGREDIENT_SELECTION_COUNT) return session;

  const choices = ids.map((id) => ({ slotId: id, optionId: id }));
  return { ...session, selections: withLockedSelections(puzzle, session.progress, choices) };
}

export function restorePlay(today: TodayPuzzle, draft: Draft): PlaySession {
  const { puzzle, progress } = today;
  const stored = draft.recovery;
  const pendingId = progress.pending?.submissionId;
  let recovery: Recovery | undefined;

  if (!progress.completed) {
    if (pendingId) {
      recovery = pendingId === stored?.submissionId ? stored : { submissionId: pendingId };
    } else if (stored && !progress.attempts.some(({ submissionId }) => submissionId === stored.submissionId)) {
      recovery = stored;
    }
  }

  return {
    progress,
    selections: withLockedSelections(puzzle, progress, draft.selections),
    recovery,
    request: recovery ? { method: "GET" } : undefined,
  };
}

export function startCook(puzzle: DailyPuzzle, session: PlaySession, submissionId: string): PlaySession {
  const count = requiredSelectionCount(puzzle);
  if (session.progress.completed || session.recovery || session.attemptResultId
    || session.selections.length !== count) {
    return session;
  }

  const selections = validSelections(puzzle, session.selections);
  if (selections.length !== count) return session;

  if (puzzle.ingredients) {
    const missed = missedIngredientIds(session.progress);
    if (selections.some(({ optionId }) => missed.has(optionId))
      || correctSelections(puzzle, session.progress).some(({ optionId }) =>
        !selections.some((selection) => selection.optionId === optionId),
      )) return session;
  }

  return {
    ...session,
    recovery: { submissionId, selections },
    request: { method: "POST" },
    error: undefined,
  };
}

export function dismissAttemptResult(session: PlaySession): PlaySession {
  return session.attemptResultId ? { ...session, attemptResultId: undefined } : session;
}

export function retryStatus(session: PlaySession): PlaySession {
  if (!session.recovery || session.request) return session;
  return { ...session, request: { method: "GET" }, error: undefined };
}

export function retryMissingSubmission(session: PlaySession): PlaySession | undefined {
  if (session.request?.method !== "GET" || !session.recovery?.selections) return;
  return { ...session, request: { method: "POST" }, error: undefined };
}

export function applyCookError(session: PlaySession, error: CookFailure): PlaySession {
  if (error.kind === "uncertain") return { ...session, request: undefined, error };

  return {
    ...session,
    recovery: undefined,
    request: undefined,
    progress: { ...session.progress, pending: undefined },
    error,
  };
}

export function isCookResult(value: unknown): value is CookResult {
  if (typeof value !== "object" || value === null) return false;
  const result = value as Partial<CookResult>;
  return typeof result.puzzleId === "string"
    && typeof result.submissionId === "string"
    && Number.isInteger(result.attemptNumber)
    && Number.isInteger(result.remainingAttempts)
    && typeof result.completed === "boolean"
    && typeof result.success === "boolean"
    && (result.stars === null || Number.isInteger(result.stars))
    && Array.isArray(result.slots)
    && result.slots.every((slot) => slot != null && typeof slot.slotId === "string"
      && typeof slot.optionId === "string" && typeof slot.correct === "boolean");
}

export function applyCookResponse(
  puzzle: DailyPuzzle,
  session: PlaySession,
  response: CookResult,
): PlaySession {
  if (!session.request || !session.recovery || session.progress.completed || response.puzzleId !== puzzle.id
    || response.submissionId !== session.recovery.submissionId) return session;

  if (response.attemptNumber <= session.progress.attemptsUsed) return session;

  const progress: PuzzleProgress = {
    attempts: [...session.progress.attempts, response],
    ...(response.playMode && { playMode: response.playMode }),
    attemptsUsed: response.attemptNumber,
    remainingAttempts: response.remainingAttempts,
    completed: response.completed,
    success: response.success,
    stars: response.stars,
    recipe: response.completed ? response.recipe : undefined,
    ...(response.completed && response.catalogMenu ? { catalogMenu: response.catalogMenu } : {}),
  };

  return {
    progress,
    selections: withLockedSelections(
      puzzle, progress, puzzle.ingredients ? [] : session.recovery.selections ?? response.slots,
    ),
    attemptResultId: response.completed ? undefined : response.submissionId,
  };
}
