import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { PUZZLE_DISPLAY_NAMES_HEADER, type ArchivePlayResponse, type CookSelection, type TodayPuzzle, type TodayPuzzleResponse } from "@/entities/puzzle/model/contracts";
import { PLAY_SCOPE_HEADER } from "@/entities/puzzle/model/play-scope";
import { JsonHttpError, postJson, requestJson } from "@/shared/api/request-json";

const TODAY_PUZZLE_URL = "/api/puzzles/today";
const ARCHIVE_PUZZLE_URL = "/api/puzzles/archive/";
const COOK_URL = "/api/cook";
const PLAY_REQUEST_TIMEOUT_MS = 20_000;

export type PlaySource = {
  date: string;
  mode?: "archive"; // Navigation scope. The server reports the result mode on progress and attempts.
  puzzleId: string;
  session: string | null;
};

export type AvailableToday = { status: "available"; today: TodayPuzzle; source: PlaySource };
type UnavailablePlay = { status: "unavailable" | "not-ready" };
export type PlayScreen = AvailableToday | UnavailablePlay | { status: "loading" | "error" };
export type TodayKey = readonly ["play", "today", string, string, number];
export type ArchiveKey = readonly ["play", "archive", string, string, string];
export type PlayKey = TodayKey | ArchiveKey;

function archiveUrl(date: string, endpoint: "play" | "cook") {
  return ARCHIVE_PUZZLE_URL + encodeURIComponent(date) + "/" + endpoint;
}

export function playQuery(queryKey: PlayKey) {
  return queryOptions({
    queryKey,
    queryFn: async ({ signal }): Promise<AvailableToday | UnavailablePlay> => {
      const archive = queryKey[1] === "archive";
      const date = queryKey[3];
      const url = archive ? archiveUrl(date, "play") : TODAY_PUZZLE_URL;
      try {
        const { data, headers } = await requestJson<TodayPuzzleResponse | ArchivePlayResponse>(url, {
          headers: displayHeaders(), signal, timeoutMs: PLAY_REQUEST_TIMEOUT_MS,
        });
        if (data?.status === "unavailable" || data?.status === "not-ready") return data;
        if (data?.status !== "available" || data.puzzle?.date !== date) throw new Error("Invalid puzzle date");
        return {
          status: "available",
          today: data,
          source: {
            date, puzzleId: data.puzzle.id, session: headers.get(PLAY_SCOPE_HEADER),
            ...(archive ? { mode: "archive" as const } : {}),
          },
        };
      } catch (error) {
        if (archive && error instanceof JsonHttpError && error.status === 404) return { status: "unavailable" };
        throw error;
      }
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

export function cookFeedbackKey(instance: string, { date, puzzleId, session, mode }: PlaySource) {
  return ["play", "cook-feedback", instance, date, puzzleId, session, mode ?? "daily"] as const;
}

function displayHeaders(session?: string | null): HeadersInit {
  return { [PUZZLE_DISPLAY_NAMES_HEADER]: "1", ...(session && { [PLAY_SCOPE_HEADER]: session }) };
}

export function submitCook({ puzzleId, submissionId, selections, session, date, mode }: CookCommand) {
  const url = mode === "archive" ? archiveUrl(date, "cook") : COOK_URL;
  return postJson<unknown>(url, { puzzleId, submissionId, selections }, {
    headers: displayHeaders(session), timeoutMs: PLAY_REQUEST_TIMEOUT_MS,
  });
}

export function cookStatusKey(instance: string, { date, puzzleId, session, submissionId, mode }: CookTarget) {
  return ["play", "cook-status", instance, date, puzzleId, session, mode ?? "daily", submissionId] as const;
}

export function readCookStatus(client: QueryClient, instance: string, target: CookTarget) {
  const { puzzleId, submissionId, session, date, mode } = target;
  const params = new URLSearchParams({ puzzleId });
  if (mode === "archive") params.set("date", date);
  const url = COOK_URL + "/" + encodeURIComponent(submissionId) + "?" + params;
  return client.fetchQuery({
    queryKey: cookStatusKey(instance, target),
    queryFn: ({ signal }) => requestJson<unknown>(url, { headers: displayHeaders(session), signal, timeoutMs: PLAY_REQUEST_TIMEOUT_MS }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
}
