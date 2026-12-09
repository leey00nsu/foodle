import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { JsonHttpError, requestJson } from "@/shared/api/request-json";

import { PUZZLE_DISPLAY_NAMES_HEADER } from "../model/contracts";
import type { ArchiveDetail } from "../model/archive";

const ARCHIVE_REQUEST_TIMEOUT_MS = 8_000;

export function archiveDetailKey(date: string) {
  return ["puzzles", "archive", date] as const;
}

export function archiveDetailQuery(date: string, revision: string) {
  return queryOptions({
    queryKey: [...archiveDetailKey(date), revision] as const,
    queryFn: async ({ signal }): Promise<ArchiveDetail | null> => {
      try {
        const { data } = await requestJson<ArchiveDetail>(`/api/puzzles/archive/${date}`, {
          headers: { [PUZZLE_DISPLAY_NAMES_HEADER]: "1" }, signal, timeoutMs: ARCHIVE_REQUEST_TIMEOUT_MS,
        });
        if (data?.date !== date || typeof data.imageUrl !== "string" ||
            !data.stats?.distribution || !Array.isArray(data.leaderboard?.entries) ||
            (data.locked !== true && !Array.isArray(data.ingredientLabels))) {
          throw new Error("Invalid archive detail");
        }
        return data;
      } catch (error) {
        if (error instanceof JsonHttpError && error.status === 404) return null;
        throw error;
      }
    },
    gcTime: 0,
    refetchOnMount: "always",
  });
}

export async function invalidateArchiveDetail(client: QueryClient, date: string) {
  const filters = { queryKey: archiveDetailKey(date) };
  // An in-flight first read can predate the completed write even when it has no cached data.
  await client.cancelQueries(filters);
  await client.invalidateQueries({ ...filters, refetchType: "active" });
}
