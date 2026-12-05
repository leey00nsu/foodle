import { queryOptions } from "@tanstack/react-query";

import { JsonHttpError, postJson, requestJson } from "@/shared/api/request-json";

import type { DailyLeaderboard } from "../model/leaderboard";
import { PLAY_SCOPE_HEADER } from "../model/play-scope";

const LEADERBOARD_URL = "/api/leaderboard";
const LEADERBOARD_REQUEST_TIMEOUT_MS = 8_000;

export function dailyLeaderboardKey(date: string, puzzleId: string) {
  return ["leaderboard", "daily", date, puzzleId] as const;
}

export function dailyLeaderboardQuery(date: string, puzzleId: string, scope: string | null, revision: string) {
  return queryOptions({
    queryKey: [...dailyLeaderboardKey(date, puzzleId), scope, revision] as const,
    queryFn: async ({ signal }): Promise<{ data: DailyLeaderboard; scope: string | null } | null> => {
      try {
        const { data, headers } = await requestJson<DailyLeaderboard>(LEADERBOARD_URL, {
          signal, headers: scope === null ? undefined : { [PLAY_SCOPE_HEADER]: scope },
          timeoutMs: LEADERBOARD_REQUEST_TIMEOUT_MS,
        });
        if (data?.date !== date) throw new Error("Invalid leaderboard date");
        return { data, scope: headers.get(PLAY_SCOPE_HEADER) };
      } catch (error) {
        if (error instanceof JsonHttpError && error.status === 404 && error.code === "PUZZLE_UNAVAILABLE") {
          return null;
        }
        throw error;
      }
    },
    gcTime: 0,
    refetchOnMount: "always",
  });
}

export async function registerForDailyLeaderboard(
  input: { puzzleId: string; nickname: string },
  signal: AbortSignal,
  scope: string | null,
) {
  const { data } = await postJson<DailyLeaderboard>(LEADERBOARD_URL, input, {
    signal, headers: scope === null ? undefined : { [PLAY_SCOPE_HEADER]: scope },
    timeoutMs: LEADERBOARD_REQUEST_TIMEOUT_MS,
  });
  return data;
}
