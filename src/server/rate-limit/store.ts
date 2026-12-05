import { and, eq, lte, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { requestRateLimits } from "@/server/db/schema";

const RATE_LIMIT_STATEMENT_TIMEOUT_MS = 2_000;

export async function reserveRequest(
  database: FoodleDatabase,
  scope: string,
  clientKey: string,
  limit: number,
  windowSeconds: number,
): Promise<number | null> {
  const bucket = and(eq(requestRateLimits.scope, scope), eq(requestRateLimits.clientKey, clientKey));

  return database.transaction(async (tx) => {
    // Bound both lock waits and SQL on this transaction's pooled connection.
    await tx.execute(sql`set local statement_timeout = ${sql.raw(String(RATE_LIMIT_STATEMENT_TIMEOUT_MS))}`);

    // INSERT reserves a new row. On conflict, PostgreSQL locks the existing row
    // even when the UPDATE predicate is false. Cleanup may delete a row before
    // this statement locks it, in which case INSERT takes its place.
    await tx.insert(requestRateLimits)
      .values({ scope, clientKey, attempts: 1, expiresAt: sql`'-infinity'::timestamptz` })
      .onConflictDoUpdate({
        target: [requestRateLimits.scope, requestRateLimits.clientKey],
        set: { attempts: sql`excluded.attempts` },
        setWhere: sql`false`,
      });

    // Sample DB time once, after acquiring the lock. A rejected request leaves
    // both the count and expiry intact.
    const { rows: [decision] } = await tx.execute<{ retryAfter: number | null }>(sql`
      with current_window as materialized (
        select attempts as previous_attempts, expires_at as previous_expiry, clock_timestamp() as admitted_at
        from ${requestRateLimits}
        where ${bucket}
      ), admitted as (
        update ${requestRateLimits}
        set
          attempts = case when previous_expiry <= admitted_at then 1 else previous_attempts + 1 end,
          expires_at = case when previous_expiry <= admitted_at
            then admitted_at + make_interval(secs => ${windowSeconds}::double precision)
            else previous_expiry end
        from current_window
        where ${bucket} and (previous_expiry <= admitted_at or previous_attempts < ${limit})
        returning 1
      )
      select case when exists (select 1 from admitted) then null
        else greatest(1, ceil(extract(epoch from previous_expiry - admitted_at)))::integer
      end as "retryAfter"
      from current_window
    `);
    if (!decision) throw new Error("Request rate limit bucket unavailable");
    return decision.retryAfter;
  }, { isolationLevel: "read committed" });
}

export async function deleteExpiredRequestRateLimits(database: FoodleDatabase): Promise<void> {
  await database.delete(requestRateLimits)
    .where(lte(requestRateLimits.expiresAt, sql`statement_timestamp()`));
}
