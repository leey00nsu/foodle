import { and, eq, sql } from "drizzle-orm";

import { dailyPuzzleAuthoring as jobs, type DailyPuzzleAuthoring } from "@/server/db/schema";

export type AuthoringLease = DailyPuzzleAuthoring & { leaseToken: string };

export function dbAfter(ms: number) {
  return sql`clock_timestamp() + ${ms} * interval '1 millisecond'`;
}

export function activeAuthoringLease(lease: AuthoringLease) {
  return and(
    eq(jobs.puzzleDate, lease.puzzleDate),
    eq(jobs.status, "pending"),
    eq(jobs.generationId, lease.generationId),
    eq(jobs.leaseToken, lease.leaseToken),
    sql`${jobs.leaseUntil} > clock_timestamp()`,
  );
}
