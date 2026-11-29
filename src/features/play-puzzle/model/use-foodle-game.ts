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

export function useFoodleGame() {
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
    const controller = new AbortController();
    const { signal } = controller;
    activeLoad.current = controller;
    const date = toKstDate(new Date());

    async function load() {
      try {
        const today = await requestJson<TodayPuzzleResponse>(TODAY_URL, { signal });
        if (!checkDay(date, signal)) return;

        if (today.status === "available") {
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
        midnightTimer = setTimeout(checkCalendar, msUntilNextKstDay(date, new Date()) + 50);
      }
    }
    function checkOnReturn() {
      if (document.visibilityState === "visible") checkCalendar();
    }

    void load();
    checkCalendar();
    window.addEventListener("focus", checkCalendar);
    document.addEventListener("visibilitychange", checkOnReturn);
    return () => {
      controller.abort();
      clearTimeout(midnightTimer);
      window.removeEventListener("focus", checkCalendar);
      document.removeEventListener("visibilitychange", checkOnReturn);
    };
  }, [checkDay, revision]);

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

  return {
    screen,
    readDraft,
    saveDraft,
    reloadToday,
    checkDay,
  };
}

type Game = ReturnType<typeof useFoodleGame>;

export function usePlaySession(
  { today, date, signal }: Extract<Screen, { status: "available" }>,
  { readDraft, saveDraft, reloadToday, checkDay }: Game,
  onCompleted: (puzzle: DailyPuzzle, result: CookResult) => void,
) {
  const { puzzle } = today;
  const [session, setSession] = useState(() => restorePlay(today, readDraft(puzzle)));
  const { progress, recovery, request, selections } = session;
  const retryAt = session.error?.kind === "rate-limit" ? session.error.retryAt : undefined;
  const [elapsedRetryAt, setElapsedRetryAt] = useState<number>();
  const retryBlocked = retryAt !== undefined && retryAt !== elapsedRetryAt;

  useEffect(() => {
    if (retryAt === undefined) return;
    const timer = setTimeout(() => setElapsedRetryAt(retryAt), Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [retryAt]);

  useEffect(() => {
    if (checkDay(date, signal)) saveDraft(puzzle, { selections, recovery });
  }, [checkDay, date, puzzle, recovery, saveDraft, selections, signal]);

  useEffect(() => {
    if (!request || !recovery) return;

    const controller = new AbortController();
    function isCurrent() {
      return !controller.signal.aborted && checkDay(date, signal);
    }
    function changeSession(update: (current: PlaySession) => PlaySession) {
      setSession((current) => current.request === request ? update(current) : current);
    }
    function uncertain(current: PlaySession): PlaySession {
      return applyCookError(current, { kind: "uncertain", message: STATUS_ERROR });
    }
    function recordCompletion(response: CookResponse) {
      if ("status" in response || !response.completed || response.puzzleId !== puzzle.id
        || response.submissionId !== recovery?.submissionId
        || response.attemptNumber <= progress.attemptsUsed) return;
      onCompleted(puzzle, response);
    }

    async function cook() {
      if (!isCurrent() || !request || !recovery) return;

      const { submissionId } = recovery;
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
          && response.submissionId === submissionId && response.attemptNumber > progress.attemptsUsed + 1) {
          reloadToday();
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
          saveDraft(puzzle, { selections });
          reloadToday();
          return;
        }
        if (error.reloadToday || code === "COOK_PENDING" || code === "GAME_COMPLETED"
          || code === "PUZZLE_NOT_FOUND") {
          reloadToday();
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
  }, [checkDay, date, onCompleted, progress.attemptsUsed, puzzle, recovery, reloadToday, request, saveDraft, selections, signal]);

  function choose(slotId: string, optionId?: string) {
    setSession((current) => {
      if (current.progress.completed || current.recovery) return current;
      const options = current.selections.filter((choice) => choice.slotId !== slotId);
      if (optionId) options.push({ slotId, optionId });
      return { ...current, selections: withLockedSelections(puzzle, current.progress, options) };
    });
  }

  function submit() {
    if (retryBlocked || !checkDay(date, signal)) return;
    const submissionId = window.crypto.randomUUID();
    setSession((current) => startCook(puzzle, current, submissionId));
  }

  function recheck() {
    if (checkDay(date, signal)) setSession(retryStatus);
  }

  return {
    session,
    retryBlocked,
    choose,
    chooseIngredients: (ids: string[]) => setSession((current) => chooseIngredients(puzzle, current, ids)),
    submit,
    recheck,
    dismissResult: () => setSession(dismissAttemptResult),
  };
}

export { LOAD_ERROR };
