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

export type PlaySession = Draft & {
  progress: PuzzleProgress;
  request?: CookRequest;
  attemptResultId?: string;
  error?: string;
};

export const POLL_INTERVAL = 2_000;
const DAY_MS = 86_400_000;
const RECOVERY_ID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export function validSelections(puzzle: DailyPuzzle, entries: unknown): CookSelection[] {
  if (!Array.isArray(entries)) return [];

  return puzzle.slots.flatMap((slot) => {
    const choice = entries.find((entry) => entry?.slotId === slot.id
      && slot.options.some(({ id }) => id === entry.optionId));
    return choice ? [{ slotId: slot.id, optionId: choice.optionId }] : [];
  });
}

export function parseDraft(puzzle: DailyPuzzle, value: unknown): Draft {
  if (!value || typeof value !== "object") return { selections: [] };
  const { selections, recovery } = value as Partial<Draft>;
  const submitted = validSelections(puzzle, recovery?.selections);

  return {
    selections: validSelections(puzzle, selections),
    ...(typeof recovery?.submissionId === "string" && RECOVERY_ID.test(recovery.submissionId)
      ? {
        recovery: {
          submissionId: recovery.submissionId,
          selections: submitted.length === puzzle.slots.length ? submitted : undefined,
        },
      }
      : {}),
  };
}

export function correctSelections(puzzle: DailyPuzzle, progress: PuzzleProgress): CookSelection[] {
  const matched = progress.attempts.flatMap(({ slots }) => slots.filter(({ correct }) => correct));
  return validSelections(puzzle, matched);
}

export function withLockedSelections(
  puzzle: DailyPuzzle,
  progress: PuzzleProgress,
  draft: CookSelection[],
): CookSelection[] {
  return validSelections(puzzle, [...correctSelections(puzzle, progress), ...draft]);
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
  if (session.progress.completed || session.recovery || session.attemptResultId
    || session.selections.length !== puzzle.slots.length) {
    return session;
  }

  const selections = validSelections(puzzle, session.selections);
  if (selections.length !== puzzle.slots.length) return session;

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

export function applyCookError(session: PlaySession, error: string, kind: "uncertain" | "failed"): PlaySession {
  if (kind === "uncertain") return { ...session, request: undefined, error };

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
    selections: withLockedSelections(puzzle, progress, session.recovery.selections ?? response.slots),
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
