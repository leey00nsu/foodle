import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { PUZZLE_DISPLAY_NAMES_HEADER, type CookSelection, type TodayPuzzle, type TodayPuzzleResponse } from "@/entities/puzzle/model/contracts";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { postJson, requestJson } from "@/shared/api/request-json";

const TODAY_PUZZLE_URL = "/api/puzzles/today";
const COOK_URL = "/api/cook";
const PLAY_REQUEST_TIMEOUT_MS = 20_000;

export type PlaySource = {
  date: string;
  puzzleId: string;
  session: string | null;
};

export type AvailableToday = { status: "available"; today: TodayPuzzle; source: PlaySource };
export type TodayScreen = AvailableToday | { status: "loading" | "error" | "unavailable" };
export type TodayKey = readonly ["play", "today", string, string, number];

export function todayQuery(queryKey: TodayKey) {
  return queryOptions({
    queryKey,
    queryFn: async ({ signal }): Promise<AvailableToday | { status: "unavailable" }> => {
      const { data, headers } = await requestJson<TodayPuzzleResponse>(TODAY_PUZZLE_URL, {
        headers: displayHeaders(), signal, timeoutMs: PLAY_REQUEST_TIMEOUT_MS,
      });
      if (data?.status === "unavailable") return data;
      const date = queryKey[3];
      if (data?.status !== "available" || data.puzzle?.date !== date) throw new Error("Invalid puzzle date");
      return {
        status: "available",
        today: data,
        source: { date, puzzleId: data.puzzle.id, session: headers.get(PLAY_SCOPE_HEADER) },
      };
    },
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    structuralSharing: false,
  });
}

export type CookTarget = PlaySource & { submissionId: string };

export type CookCommand = CookTarget & { selections: CookSelection[] };

export function cookMutationKey(instance: string) {
  return ["play", "cook", instance] as const;
}

export function cookFeedbackKey(instance: string, { date, puzzleId, session }: PlaySource) {
  return ["play", "cook-feedback", instance, date, puzzleId, session] as const;
}

function displayHeaders(session?: string | null): HeadersInit {
  return { [PUZZLE_DISPLAY_NAMES_HEADER]: "1", ...(session && { [PLAY_SCOPE_HEADER]: session }) };
}

export function submitCook({ puzzleId, submissionId, selections, session }: CookCommand) {
  return postJson<unknown>(COOK_URL, { puzzleId, submissionId, selections }, {
    headers: displayHeaders(session), timeoutMs: PLAY_REQUEST_TIMEOUT_MS,
  });
}

export function cookStatusKey(instance: string, { date, puzzleId, session, submissionId }: CookTarget) {
  return ["play", "cook-status", instance, date, puzzleId, session, submissionId] as const;
}

export function readCookStatus(client: QueryClient, instance: string, target: CookTarget) {
  const { puzzleId, submissionId, session } = target;
  const url = COOK_URL + "/" + encodeURIComponent(submissionId) + "?puzzleId=" + encodeURIComponent(puzzleId);
  return client.fetchQuery({
    queryKey: cookStatusKey(instance, target),
    queryFn: ({ signal }) => requestJson<unknown>(url, { headers: displayHeaders(session), signal, timeoutMs: PLAY_REQUEST_TIMEOUT_MS }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
}
