import { isCancelledError, type QueryClient } from "@tanstack/react-query";

import type { CookResult, DailyPuzzle, PuzzleProgress } from "@/entities/puzzle/model/contracts";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { JsonHttpError } from "@/shared/api/request-json";
import { toKstDate } from "@/shared/lib/kst-date";

import {
  cookFeedbackKey, cookStatusKey, readCookStatus, type AvailableToday, type CookTarget, type PlaySource, type TodayKey,
  type submitCook,
} from "../api/play-requests";
import type { PlayIntent } from "./play-context";
import type { PlayDraftStorage, PreviousCook } from "./play-drafts";
import {
  applyCookError, applyCookResponse, chooseIngredients, dismissAttemptResult, isCookResult,
  retryMissingSubmission, retryStatus, startCook, STATUS_ERROR, withLockedSelections, type PlaySession,
} from "./play-state";
import type { PlayStore } from "./play-store";

type ActiveToday = { key: TodayKey; snapshot: AvailableToday };
type PendingRequest = NonNullable<PlaySession["request"]>;
type PuzzleIdentity = Pick<DailyPuzzle, "id" | "date" | "targetImageUrl">;

const uncertain = (session: PlaySession) => applyCookError(session, { kind: "uncertain", message: STATUS_ERROR });

function sameSource(a: PlaySource | undefined, b: PlaySource) {
  return a?.date === b.date && a.puzzleId === b.puzzleId && a.session === b.session;
}

function matchesResult(target: CookTarget, data: unknown): data is CookResult {
  return isCookResult(data) && data.puzzleId === target.puzzleId && data.submissionId === target.submissionId;
}

function resultProgress(result: CookResult): PuzzleProgress {
  return {
    attempts: [result], attemptsUsed: result.attemptNumber, remainingAttempts: result.remainingAttempts,
    completed: result.completed, success: result.success, stars: result.stars,
    recipe: result.recipe, catalogMenu: result.catalogMenu,
  };
}

const MAX_PREVIOUS_SUBMISSION_READS = 3;
const LEGACY_COOK_PENDING_HTTP_STATUS = 202;

export function createPlayRuntime({
  client, store, drafts, currentToday, reloadToday, onCompletion, onSessionChange,
  date = () => toKstDate(new Date()), submissionId = () => window.crypto.randomUUID(),
}: {
  client: QueryClient;
  store: PlayStore;
  drafts: PlayDraftStorage;
  currentToday: () => ActiveToday | undefined;
  reloadToday: () => void;
  onCompletion: (puzzle: PuzzleIdentity, progress: PuzzleProgress, origin: "current" | "previous" | "restored") => void;
  onSessionChange: (source: PlaySource) => void;
  date?: () => string;
  submissionId?: () => string;
}) {
  const running = new Map<string, { target: CookTarget; key: TodayKey; method: PendingRequest["method"] }>();
  const previousChecks = new Set<string>();
  const previousInFlight = new Set<string>();
  const previousReadAttempts = new Map<string, number>();
  let lastScope: PlaySource | undefined;
  let reconcile: { target: CookTarget; checkedStatus: boolean } | undefined;

  function current(source: PlaySource) {
    const active = currentToday();
    return active?.snapshot.source === source && source.date === date() ? active : undefined;
  }

  function update(active: ActiveToday, transition: (session: PlaySession) => PlaySession, save = true) {
    const { snapshot } = active;
    const next = store.transition(snapshot.source, snapshot.today.progress, transition);
    if (next) {
      client.setQueryData(cookFeedbackKey(active.key[2], snapshot.source), next.error ?? null);
      if (save) drafts.save(snapshot, next);
    }
    return next;
  }

  function cancelStaleReads(key: TodayKey) {
    for (const { target, key: started, method } of running.values()) {
      if (method === "GET" && started !== key && target.date === key[3]) {
        void client.cancelQueries({ queryKey: cookStatusKey(started[2], target), exact: true });
      }
    }
  }

  function sync(snapshot: AvailableToday, restore: boolean, returning = false) {
    const { source, today } = snapshot;
    const active = current(source);
    if (!active) return;
    if (lastScope && lastScope.session !== source.session && source.date === lastScope.date) {
      onSessionChange(source);
    }
    lastScope = source;
    const state = store.getState();
    if (state.source === source || (!restore && !sameSource(state.source, source))) return;

    const pending = reconcile;
    reconcile = undefined;
    const sameSubmission = pending && sameSource(pending.target, source);
    const finalId = today.progress.attempts.at(-1)?.submissionId;
    const draft = drafts.restore(snapshot);
    const retainedId = today.progress.pending?.submissionId ?? draft.recovery?.submissionId;
    const returningToPlay = returning && sameSource(state.source, source);
    const checked = sameSubmission && pending.checkedStatus && retainedId === pending.target.submissionId;
    const waitingForPlayer = returningToPlay && state.recovery && state.recovery.submissionId === retainedId && !state.request;
    const settledOnReturn = returningToPlay && source.session && state.request && finalId === state.recovery?.submissionId;
    const settledSubmission = settledOnReturn || (sameSubmission && finalId === pending.target.submissionId);
    const restored = store.restore(snapshot, draft, checked || waitingForPlayer ? "manual" : returningToPlay ? "lookup-only" : undefined,
      settledSubmission ? finalId : undefined);
    client.setQueryData(cookFeedbackKey(active.key[2], source), restored?.error ?? null);
    drafts.save(snapshot, store.getState());
    if (today.progress.completed) {
      onCompletion(today.puzzle, today.progress, settledSubmission ? "current" : "restored");
    }
  }

  function dispatch(source: PlaySource, intent: PlayIntent) {
    const active = current(source);
    if (!active) return;
    const { puzzle } = active.snapshot.today;
    const next = update(active, (session) => {
      switch (intent.type) {
        case "choose": {
          if (session.progress.completed || session.recovery) return session;
          const selections = session.selections.filter((choice) => choice.slotId !== intent.slotId);
          if (intent.optionId) selections.push({ slotId: intent.slotId, optionId: intent.optionId });
          return { ...session, selections: withLockedSelections(puzzle, session.progress, selections) };
        }
        case "chooseIngredients":
          return chooseIngredients(puzzle, session, intent.ids);
        case "submit":
          return session.recovery || session.progress.completed || session.attemptResultId
            ? session : startCook(puzzle, session, submissionId());
        case "recheck":
          return retryStatus(session);
        case "dismissResult":
          return dismissAttemptResult(session);
      }
    }, intent.type !== "submit");

    if (next?.request?.method === "POST" && intent.type === "submit") {
      drafts.rememberPost(active.snapshot, { selections: next.selections, recovery: next.recovery });
    }
  }

  function finishPrevious(target: PreviousCook, result: CookResult) {
    const session = (currentToday()?.snapshot.source ?? lastScope)?.session;
    if (session && target.session && session !== target.session) return;
    if (result.attemptNumber <= target.attemptsUsed) return;
    if (result.completed) {
      onCompletion({ id: target.puzzleId, date: target.date, targetImageUrl: target.targetImageUrl },
        resultProgress(result), "previous");
    }
    drafts.retire(target);
    previousChecks.add(target.submissionId);
    previousReadAttempts.delete(target.submissionId);
  }

  function recoverPrevious(instance: string) {
    const source = currentToday()?.snapshot.source;
    for (const previous of drafts.previousCooks(date())) {
      const id = previous.submissionId;
      const attempts = previousReadAttempts.get(id) ?? 0;
      if (running.has(id) || previousChecks.has(id) || previousInFlight.has(id) || attempts >= MAX_PREVIOUS_SUBMISSION_READS
        || (source?.session && previous.session && source.session !== previous.session)) continue;
      previousInFlight.add(id);
      previousReadAttempts.set(id, attempts + 1);
      void readCookStatus(client, instance, previous).then(({ data, status, headers }) => {
        const responseScope = headers.get(PLAY_SCOPE_HEADER);
        if (status !== LEGACY_COOK_PENDING_HTTP_STATUS && (!responseScope || !previous.session || responseScope === previous.session)
          && matchesResult(previous, data)) finishPrevious(previous, data);
      }).catch(() => {
        // An unresolved old ID remains available on a later reload. It can only be read by GET.
      }).finally(() => {
        previousInFlight.delete(id);
      });
    }
  }

  async function run(source: PlaySource, request: PendingRequest, post: typeof submitCook) {
    const active = current(source);
    const { recovery, request: currentRequest } = store.getState();
    if (!active || !recovery || currentRequest !== request || running.has(recovery.submissionId)) return;
    const { key, snapshot } = active;
    const { puzzle, progress } = snapshot.today;
    const target = { ...source, submissionId: recovery.submissionId };
    running.set(target.submissionId, { target, key, method: request.method });

    function settlingToday() {
      const state = store.getState();
      if (!state.source || state.recovery?.submissionId !== target.submissionId) return;
      if (state.source === source && state.request === request) return current(source);
      // A re-entry GET can verify the same live command while the original POST finishes.
      if (request.method === "POST" && source.session && sameSource(state.source, source)
        && state.request?.lookupOnly) return current(state.source);
    }

    function reload(latest: ActiveToday, clearRecovery = false) {
      if (clearRecovery) {
        update(latest, (state) => ({ ...state, recovery: undefined, request: undefined }));
      } else {
        update(latest, uncertain);
        reconcile = { target, checkedStatus: request.method === "GET" };
      }
      reloadToday();
    }

    try {
      const { data, status, headers } = request.method === "POST" && recovery.selections
        ? await post({ ...target, selections: recovery.selections })
        : await readCookStatus(client, key[2], target);
      const responseScope = headers.get(PLAY_SCOPE_HEADER);
      if (responseScope && source.session && responseScope !== source.session) {
        const latest = settlingToday();
        if (latest) reload(latest);
        return;
      }
      if (status !== LEGACY_COOK_PENDING_HTTP_STATUS && matchesResult(target, data) && source.date < date()) {
        finishPrevious({ ...target, attemptsUsed: progress.attemptsUsed, targetImageUrl: puzzle.targetImageUrl }, data);
        return;
      }
      const latest = settlingToday();
      if (!latest) return;
      if (status === LEGACY_COOK_PENDING_HTTP_STATUS || !matchesResult(target, data)) {
        update(latest, uncertain);
        return;
      }
      if (data.attemptNumber > latest.snapshot.today.progress.attemptsUsed + 1) {
        reload(latest);
        return;
      }
      const next = update(latest, (state) => {
        const applied = applyCookResponse(puzzle, state, data);
        return applied === state ? uncertain(state) : applied;
      }, false);
      if (!next) return;
      client.setQueryData(cookFeedbackKey(key[2], source), next.error ?? null);
      const settled = { ...latest.snapshot, today: { ...latest.snapshot.today, progress: next.progress } };
      if (next.recovery) {
        drafts.save(latest.snapshot, next);
      } else {
        client.setQueryData(latest.key, settled);
        drafts.save(settled, next);
        if (next.progress.completed) onCompletion(puzzle, next.progress, "current");
      }
    } catch (error) {
      const latest = settlingToday();
      if (!latest || isCancelledError(error)) return;
      if (!(error instanceof JsonHttpError)) {
        update(latest, uncertain);
        return;
      }

      const { code } = error;
      const responseScope = error.headers.get(PLAY_SCOPE_HEADER);
      if (code === "SUBMISSION_CONFLICT" || (code === "INVALID_REQUEST" && error.reloadToday)) {
        reload(latest, true);
      } else if ((responseScope && source.session && responseScope !== source.session)
        || error.reloadToday || code === "COOK_PENDING" || code === "GAME_COMPLETED"
        || code === "PUZZLE_NOT_FOUND") {
        reload(latest);
      } else {
        update(latest, (state) => {
          if (request.lookupOnly && error.status === 404 && code === "SUBMISSION_NOT_FOUND") return uncertain(state);
          if (request.method === "GET" && error.status === 404 && code === "SUBMISSION_NOT_FOUND"
            && responseScope === source.session && drafts.ownsPost(latest.snapshot, recovery)) {
            const retry = retryMissingSubmission(state);
            if (retry) return retry;
          }
          if (code === "IMAGE_GENERATION_FAILED") {
            const retryWithSelections = Boolean(state.recovery?.selections?.length);
            const summary = "준비된 요리 이미지가 없어요. 남은 시도 횟수는 그대로예요.";
            return applyCookError(state, {
              kind: "image-unavailable", retryWithSelections,
              message: retryWithSelections ? summary : summary + " 재료를 다시 골라 주세요.",
            });
          }
          if (code === "INVALID_REQUEST" || code === "SUBMISSION_NOT_FOUND") {
            return applyCookError(state, { kind: "request", message: code === "INVALID_REQUEST"
              ? "재료 선택을 처리하지 못했어요. 선택을 확인해 주세요."
              : "이전 제출을 찾지 못했어요. 다시 요리할 수 있어요." });
          }
          return uncertain(state);
        });
      }
    } finally {
      running.delete(target.submissionId);
      if (source.date < date()) recoverPrevious(key[2]);
      const next = store.getState();
      // A replacement snapshot may have queued a lookup while the old network request was still running.
      if (next.source && next.source !== source && next.request && next.recovery?.submissionId === target.submissionId) {
        void run(next.source, next.request, post);
      }
    }
  }

  return { cancelStaleReads, dispatch, recoverPrevious, run, sync };
}
