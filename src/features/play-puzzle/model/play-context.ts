"use client";

import { useIsFetching, useIsMutating, useQuery } from "@tanstack/react-query";
import { createContext, useContext, useMemo } from "react";
import { useStore } from "zustand";

import { toKstDate } from "@/shared/lib/kst-date";

import { cookFeedbackKey, cookMutationKey, cookStatusKey, todayQuery, type CookCommand, type PlaySource, type TodayKey, type TodayScreen } from "../api/play-requests";
import type { CookFailure } from "./play-state";
import type { PlayStore } from "./play-store";

export const LOAD_ERROR = "오늘의 문제를 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.";

export const TodayContext = createContext<{ key: TodayKey; reloadToday: () => void } | null>(null);
export const PlayStoreContext = createContext<PlayStore | null>(null);

export type PlayIntent =
  | { type: "choose"; slotId: string; optionId?: string }
  | { type: "chooseIngredients"; ids: string[] }
  | { type: "submit" | "recheck" | "dismissResult" };

export const PlayActionsContext = createContext<((source: PlaySource, intent: PlayIntent) => void) | null>(null);

export function useTodayScreen(): { screen: TodayScreen; reloadToday: () => void } {
  const context = useContext(TodayContext);
  if (!context) throw new Error("Missing today query coordinator");
  const query = useQuery({ ...todayQuery(context.key), enabled: false });
  return {
    screen: context.key[3] === toKstDate(new Date())
      ? query.data ?? { status: query.isError ? "error" : "loading" }
      : { status: "loading" },
    reloadToday: context.reloadToday,
  };
}

export function usePlayStore<T>(selector: (state: ReturnType<PlayStore["getState"]>) => T): T {
  const store = useContext(PlayStoreContext);
  if (!store) throw new Error("Missing play store");
  return useStore(store, selector);
}

export function usePlayActions(source: PlaySource) {
  const dispatch = useContext(PlayActionsContext);
  if (!dispatch) throw new Error("Missing play actions");
  return useMemo(() => ({
    choose: (slotId: string, optionId?: string) => dispatch(source, { type: "choose", slotId, optionId }),
    chooseIngredients: (ids: string[]) => dispatch(source, { type: "chooseIngredients", ids }),
    submit: () => dispatch(source, { type: "submit" }),
    recheck: () => dispatch(source, { type: "recheck" }),
    dismissResult: () => dispatch(source, { type: "dismissResult" }),
  }), [dispatch, source]);
}

export function useCookNetwork(source: PlaySource, submissionId?: string) {
  const context = useContext(TodayContext);
  if (!context) throw new Error("Missing today query coordinator");
  const instance = context.key[2];
  const failures = useQuery<CookFailure | null>({ queryKey: cookFeedbackKey(instance, source), enabled: false });
  const posts = useIsMutating({
    mutationKey: cookMutationKey(instance),
    predicate: ({ state }) => {
      const command = state.variables as CookCommand | undefined;
      return command?.submissionId === submissionId && command?.date === source.date
        && command?.puzzleId === source.puzzleId && command?.session === source.session;
    },
  });
  const reads = useIsFetching({
    queryKey: cookStatusKey(instance, { ...source, submissionId: submissionId ?? "" }),
    exact: true,
  });
  return { pending: posts + reads > 0, failure: failures.data ?? undefined };
}
