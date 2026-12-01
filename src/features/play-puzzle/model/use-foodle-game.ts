"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { CookResponse, CookResult, DailyPuzzle, TodayPuzzle, TodayPuzzleResponse } from "@/entities/puzzle";
import { msUntilNextKstDay, toKstDate } from "@/shared/lib/kst-date";
import {
  applyCookError,
  applyCookResponse,
  chooseIngredients,
  dismissAttemptResult,
  parseDraft,
  restorePlay,
  retryMissingSubmission,
  retryStatus,
  startCook,
  withLockedSelections,
  type CookFailure,
  type Draft,
  type PlaySession,
} from "./play-state";

const TODAY_URL = "/api/puzzles/today";
const COOK_URL = "/api/cook";
const LOAD_ERROR = "오늘의 문제를 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.";
const STATUS_ERROR = "제출 결과를 확인하지 못했어요. 같은 제출을 다시 확인할 수 있어요.";
const REQUEST_TIMEOUT = 20_000;
const FINAL_COOK_ERRORS: Partial<Record<string, CookFailure["message"]>> = {
  INVALID_REQUEST: "재료 선택을 처리하지 못했어요. 선택을 확인해 주세요.",
  SUBMISSION_NOT_FOUND: "이전 제출을 찾지 못했어요. 다시 요리할 수 있어요.",
};

type Screen =
  | { status: "loading" }
  | { status: "error" | "unavailable"; date: string }
  | { status: "available"; date: string; today: TodayPuzzle; signal: AbortSignal };

type AvailableScreen = Extract<Screen, { status: "available" }>;

function readStorage(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

const unsavedDrafts = new Map<string, Draft>();

function draftKey(puzzle: DailyPuzzle) {
  return ["foodle", "draft", puzzle.date, puzzle.id].join(":");
}

class RequestError extends Error {
  constructor(readonly code?: string, readonly reloadToday = false, readonly retryAfter?: number) {
    super(code);
  }
}

function generationLimitMessage(seconds?: number) {
  const wait = !seconds ? "잠시" : seconds < 60 ? seconds + "초"
    : seconds < 3600 ? Math.ceil(seconds / 60) + "분" : Math.ceil(seconds / 3600) + "시간";
  return "새 요리 이미지 생성 한도에 도달했어요. 기회는 그대로예요. " + wait + " 뒤에 다시 요리해 주세요.";
}

async function requestJson<T>(path: string, { signal, ...options }: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();

  try {
    const response = await fetch(path, { cache: "no-store", ...options, signal: controller.signal });
    const payload = await response.json();
    if (!response.ok) {
      const retryAfter = Number(response.headers.get("Retry-After"));
      throw new RequestError(
        payload?.error?.code,
        payload?.error?.reloadToday === true,
        Number.isSafeInteger(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      );
    }
    return payload;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export function useFoodleGame(enabled: boolean) {
  const [screen, setScreen] = useState<Screen>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  const activeLoad = useRef<AbortController | null>(null);

  const reloadToday = useCallback(() => {
    activeLoad.current?.abort();
    setScreen({ status: "loading" });
    setRevision((value) => value + 1);
  }, []);

  const checkDay = useCallback((date: string, signal: AbortSignal) => {
    if (signal.aborted) return false;
    if (toKstDate(new Date()) === date) return true;
    reloadToday();
    return false;
  }, [reloadToday]);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    const { signal } = controller;
    activeLoad.current = controller;
    const date = toKstDate(new Date());

    async function load() {
      try {
        const today = await requestJson<TodayPuzzleResponse>(TODAY_URL, { signal });
        if (!checkDay(date, signal)) return;

        if (today.status === "available" && today.puzzle.date === date) {
          setScreen({ status: "available", today, date, signal });
        } else {
          setScreen({ status: today.status === "unavailable" ? "unavailable" : "error", date });
        }
      } catch {
        if (checkDay(date, signal)) setScreen({ status: "error", date });
      }
    }

    let midnightTimer: ReturnType<typeof setTimeout>;
    function checkCalendar() {
      clearTimeout(midnightTimer);
      if (checkDay(date, signal)) {
        midnightTimer = setTimeout(checkCalendar, msUntilNextKstDay(date, new Date()));
      }
    }
    function checkOnReturn() {
      if (document.visibilityState === "visible") checkCalendar();
    }

    void load();
    checkCalendar();
    window.addEventListener("focus", checkCalendar);
    window.addEventListener("pageshow", checkCalendar);
    document.addEventListener("visibilitychange", checkOnReturn);
    return () => {
      controller.abort();
      clearTimeout(midnightTimer);
      window.removeEventListener("focus", checkCalendar);
      window.removeEventListener("pageshow", checkCalendar);
      document.removeEventListener("visibilitychange", checkOnReturn);
    };
  }, [checkDay, enabled, revision]);

  const readDraft = useCallback((puzzle: DailyPuzzle) => {
    const key = draftKey(puzzle);
    return parseDraft(puzzle, unsavedDrafts.get(key) ?? readStorage(key));
  }, []);

  const saveDraft = useCallback((puzzle: DailyPuzzle, draft: Draft) => {
    const key = draftKey(puzzle);
    try {
      window.localStorage.setItem(key, JSON.stringify(draft));
      unsavedDrafts.delete(key);
    } catch {
      unsavedDrafts.set(key, draft);
    }
  }, []);

  const currentScreen: Screen = screen.status === "loading"
    || (screen.date === toKstDate(new Date()) && (screen.status !== "available" || !screen.signal.aborted))
    ? screen : { status: "loading" };

  return {
    screen: currentScreen,
    readDraft,
    saveDraft,
    reloadToday,
    checkDay,
  };
}

type Game = ReturnType<typeof useFoodleGame>;

type RestoredSession = {
  source: AvailableScreen;
  session: PlaySession;
  reconcilingSubmissionId?: string;
  reconciledCompletionId?: string;
};

export function usePlaySession(
  { screen, readDraft, saveDraft, reloadToday, checkDay }: Game,
  restore: boolean,
  onCompleted: (puzzle: DailyPuzzle, result: CookResult) => void,
) {
  const [restored, setRestored] = useState<RestoredSession>();
  const source = screen.status === "available" ? screen : undefined;
  const puzzle = source?.today.puzzle;
  const continuing = restored && source && restored.source.today.puzzle.id === source.today.puzzle.id
    && restored.source.date === source.date;
  if (source && (restore || continuing) && restored?.source !== source) {
    const { progress, puzzle } = source.today;
    const finalId = progress.completed ? progress.attempts.at(-1)?.submissionId : undefined;
    // A new today response can settle a cook after a conflict or a gap in the local history.
    const reconciledCompletionId = continuing && finalId === restored.reconcilingSubmissionId ? finalId : undefined;
    setRestored({ source, session: restorePlay(source.today, readDraft(puzzle)), reconciledCompletionId });
  }

  const active = restored?.source === source ? restored : undefined;
  const session = active?.session;
  const { date, signal } = source ?? {};
  const { progress, recovery, request, selections } = session ?? {};
  const attemptsUsed = progress?.attemptsUsed;
  const retryAt = session?.error?.kind === "rate-limit" ? session.error.retryAt : undefined;
  const [elapsedRetryAt, setElapsedRetryAt] = useState<number>();
  const retryBlocked = retryAt !== undefined && retryAt !== elapsedRetryAt;

  const updateSession = useCallback((source: AvailableScreen, update: (current: PlaySession) => PlaySession) => {
    setRestored((current) => {
      if (current?.source !== source) return current;
      const session = update(current.session);
      return session === current.session ? current : { ...current, session };
    });
  }, []);

  useEffect(() => {
    if (retryAt === undefined) return;
    const timer = setTimeout(() => setElapsedRetryAt(retryAt), Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [retryAt]);

  useEffect(() => {
    if (puzzle && selections && date && signal && checkDay(date, signal)) saveDraft(puzzle, { selections, recovery });
  }, [checkDay, date, puzzle, recovery, saveDraft, selections, signal]);

  useEffect(() => {
    if (!source || !request || !recovery || attemptsUsed === undefined || !selections) return;

    const activeSource = source;
    const settledAttempts = attemptsUsed;
    const activeSelections = selections;
    const { today: { puzzle }, date, signal } = source;
    const { submissionId } = recovery;
    const controller = new AbortController();
    function isCurrent() {
      return !controller.signal.aborted && checkDay(date, signal);
    }
    function changeSession(update: (current: PlaySession) => PlaySession) {
      updateSession(activeSource, (current) => current.request === request ? update(current) : current);
    }
    function uncertain(current: PlaySession): PlaySession {
      return applyCookError(current, { kind: "uncertain", message: STATUS_ERROR });
    }
    function reconcileToday() {
      setRestored((current) => current?.source === activeSource
        ? { ...current, reconcilingSubmissionId: submissionId } : current);
      reloadToday();
    }
    function recordCompletion(response: CookResponse) {
      if ("status" in response || !response.completed || response.puzzleId !== puzzle.id
        || response.submissionId !== submissionId
        || response.attemptNumber <= settledAttempts) return;
      onCompleted(puzzle, response);
    }

    async function cook() {
      if (!isCurrent() || !request || !recovery) return;

      try {
        const response = request.method === "POST"
          ? await requestJson<CookResponse>(COOK_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ puzzleId: puzzle.id, submissionId, selections: recovery.selections }),
            signal: controller.signal,
          })
          : await requestJson<CookResponse>(
            COOK_URL + "/" + encodeURIComponent(submissionId) + "?puzzleId=" + encodeURIComponent(puzzle.id),
            { signal: controller.signal },
          );

        recordCompletion(response);
        if (!isCurrent()) return;
        if (!("status" in response) && response.puzzleId === puzzle.id
          && response.submissionId === submissionId && response.attemptNumber > settledAttempts + 1) {
          reconcileToday();
          return;
        }
        changeSession((current) => {
          const next = applyCookResponse(puzzle, current, response);
          return next === current ? uncertain(current) : next;
        });
      } catch (error) {
        if (toKstDate(new Date()) !== date) {
          // The completed result may already be committed when the day rollover aborts this request.
          try {
            recordCompletion(await requestJson<CookResponse>(
              COOK_URL + "/" + encodeURIComponent(submissionId) + "?puzzleId=" + encodeURIComponent(puzzle.id), {},
            ));
          } catch {
            // A status check that has no settled completion leaves history untouched.
          }
          return;
        }
        if (!isCurrent()) return;
        if (!(error instanceof RequestError)) {
          changeSession(uncertain);
          return;
        }

        const { code } = error;
        if (code === "SUBMISSION_CONFLICT" || (code === "INVALID_REQUEST" && error.reloadToday)) {
          saveDraft(puzzle, { selections: activeSelections });
          reloadToday();
          return;
        }
        if (error.reloadToday || code === "COOK_PENDING" || code === "GAME_COMPLETED"
          || code === "PUZZLE_NOT_FOUND") {
          reconcileToday();
          return;
        }

        changeSession((current) => {
          const resend = code === "SUBMISSION_NOT_FOUND" ? retryMissingSubmission(current) : undefined;
          if (resend) return resend;

          if (code === "IMAGE_GENERATION_FAILED") {
            const retryWithSelections = Boolean(current.recovery?.selections?.length);
            const summary = "요리 이미지를 만들지 못했어요. 시도 횟수는 차감되지 않았어요.";
            return applyCookError(current, {
              kind: "generation",
              message: retryWithSelections ? summary : summary + " 재료를 다시 골라 주세요.",
              retryWithSelections,
            });
          }
          if (code === "GENERATION_RATE_LIMITED") {
            return applyCookError(current, {
              kind: "rate-limit",
              message: generationLimitMessage(error.retryAfter),
              retryAt: error.retryAfter ? Date.now() + error.retryAfter * 1000 : undefined,
            });
          }
          const message = code ? FINAL_COOK_ERRORS[code] : undefined;
          return message ? applyCookError(current, { kind: "request", message }) : uncertain(current);
        });
      }
    }

    const timer = setTimeout(() => void cook(), request.delay);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [attemptsUsed, checkDay, onCompleted, recovery, reloadToday, request, saveDraft, selections, source, updateSession]);

  if (!source || !session) return undefined;

  const { today: { puzzle: activePuzzle }, date: activeDate, signal: activeSignal } = source;
  const setSession = (update: (current: PlaySession) => PlaySession) => updateSession(source, update);

  function choose(slotId: string, optionId?: string) {
    setSession((current) => {
      if (current.progress.completed || current.recovery) return current;
      const options = current.selections.filter((choice) => choice.slotId !== slotId);
      if (optionId) options.push({ slotId, optionId });
      return { ...current, selections: withLockedSelections(activePuzzle, current.progress, options) };
    });
  }

  function submit() {
    if (retryBlocked || !checkDay(activeDate, activeSignal)) return;
    const submissionId = window.crypto.randomUUID();
    setSession((current) => startCook(activePuzzle, current, submissionId));
  }

  function recheck() {
    if (checkDay(activeDate, activeSignal)) setSession(retryStatus);
  }

  const newCompletionId = active?.reconciledCompletionId
    ?? (session.progress.completed && !source.today.progress.completed ? session.progress.attempts.at(-1)?.submissionId : undefined);

  return {
    session,
    newCompletionId,
    retryBlocked,
    choose,
    chooseIngredients: (ids: string[]) => setSession((current) => chooseIngredients(activePuzzle, current, ids)),
    submit,
    recheck,
    dismissResult: () => setSession(dismissAttemptResult),
  };
}

export { LOAD_ERROR };
