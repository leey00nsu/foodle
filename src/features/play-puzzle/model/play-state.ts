import type {
  CookResponse,
  CookSelection,
  DailyPuzzle,
  PuzzleProgress,
  TodayPuzzle,
} from "@/entities/puzzle";

export type Recovery = {
  submissionId: string;
  selections?: CookSelection[];
};

export type Draft = {
  selections: CookSelection[];
  recovery?: Recovery;
};

type CookRequest = {
  method: "POST" | "GET";
  delay: number;
};

export type CookFailure =
  | { kind: "generation"; message: string; retryWithSelections: boolean }
  | { kind: "rate-limit"; message: string; retryAt?: number }
  | { kind: "uncertain" | "request"; message: string };

export type PlaySession = Draft & {
  progress: PuzzleProgress;
  request?: CookRequest;
  attemptResultId?: string;
  error?: CookFailure;
};

export const POLL_INTERVAL = 2_000;
const DAY_MS = 86_400_000;
const INGREDIENT_SELECTION_COUNT = 3;
const RECOVERY_ID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export function requiredSelectionCount(puzzle: DailyPuzzle): number {
  return puzzle.ingredients ? INGREDIENT_SELECTION_COUNT : puzzle.slots.length;
}

export function validSelections(puzzle: DailyPuzzle, entries: unknown): CookSelection[] {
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
    ...(typeof recovery?.submissionId === "string" && RECOVERY_ID.test(recovery.submissionId)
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
    request: recovery ? { method: "GET", delay: 0 } : undefined,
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
    request: { method: "POST", delay: 0 },
    error: undefined,
  };
}

export function dismissAttemptResult(session: PlaySession): PlaySession {
  return session.attemptResultId ? { ...session, attemptResultId: undefined } : session;
}

export function retryStatus(session: PlaySession): PlaySession {
  if (!session.recovery || session.request) return session;
  return { ...session, request: { method: "GET", delay: 0 }, error: undefined };
}

export function retryMissingSubmission(session: PlaySession): PlaySession | undefined {
  if (session.request?.method !== "GET" || !session.recovery?.selections) return;
  return { ...session, request: { method: "POST", delay: 0 }, error: undefined };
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

export function applyCookResponse(
  puzzle: DailyPuzzle,
  session: PlaySession,
  response: CookResponse,
): PlaySession {
  if (!session.request || !session.recovery || session.progress.completed || response.puzzleId !== puzzle.id
    || response.submissionId !== session.recovery.submissionId) return session;

  if ("status" in response) {
    return {
      ...session,
      progress: { ...session.progress, pending: response },
      request: { method: "GET", delay: POLL_INTERVAL },
    };
  }

  if (response.attemptNumber <= session.progress.attemptsUsed) return session;

  const progress: PuzzleProgress = {
    attempts: [...session.progress.attempts, response],
    attemptsUsed: response.attemptNumber,
    remainingAttempts: response.remainingAttempts,
    completed: response.completed,
    success: response.success,
    stars: response.stars,
    recipe: response.completed ? response.recipe : undefined,
  };

  return {
    progress,
    selections: withLockedSelections(
      puzzle, progress, puzzle.ingredients ? [] : session.recovery.selections ?? response.slots,
    ),
    attemptResultId: response.completed ? undefined : response.submissionId,
  };
}

function parseDate(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
}

export function clearDates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((date): date is string =>
    typeof date === "string" && Number.isFinite(parseDate(date)),
  ))].sort();
}

export function consecutiveClears(dates: string[], today: string): number {
  const days = new Set(dates.map(parseDate));
  let day = parseDate(today);
  if (!days.has(day)) day -= DAY_MS;

  let count = 0;
  while (days.has(day) && Number.isFinite(day)) {
    count += 1;
    day -= DAY_MS;
  }
  return count;
}
