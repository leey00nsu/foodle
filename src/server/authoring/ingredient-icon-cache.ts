import { randomUUID } from "node:crypto";

import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzleAuthoring as jobs, dailyPuzzles, ingredientIconCache as cache } from "@/server/db/schema";

import type { IconFailure, IngredientIconJob } from "./ingredient-icon-jobs";

export type CachedIngredientIcon = typeof cache.$inferSelect;
export type NewIngredientIconEntry = Omit<typeof cache.$inferInsert, "pixelModel">;
const leaseMs = 35_000;

function cacheEntry(pixelModel: string, ingredientKey: string) {
  return and(eq(cache.pixelModel, pixelModel), eq(cache.ingredientKey, ingredientKey));
}

export async function findCachedIngredientIcons(database: FoodleDatabase, model: string, keys: string[]) {
  if (!keys.length) return new Map<string, CachedIngredientIcon>();
  const rows = await database.select().from(cache).where(and(
    eq(cache.pixelModel, model), inArray(cache.ingredientKey, keys),
  ));
  return new Map(rows.map((row) => [row.ingredientKey, row]));
}

export function findLegacyIngredientIconSnapshots(database: FoodleDatabase, model: string, includeShared: boolean) {
  return database.select({
    recipe: jobs.recipe,
    icons: jobs.ingredientIconJobs,
    puzzleIcons: sql<Record<string, string> | null>`${dailyPuzzles.publicData}->'ingredientIcons'`,
  }).from(jobs)
    .innerJoin(dailyPuzzles, and(
      eq(jobs.puzzleId, dailyPuzzles.id),
      eq(jobs.puzzleDate, dailyPuzzles.puzzleDate),
      eq(jobs.targetImageUrl, dailyPuzzles.targetImageUrl),
      eq(jobs.status, dailyPuzzles.status),
    ))
    .where(and(
      eq(jobs.pixelModel, model),
      inArray(jobs.status, ["draft", "published"]),
      includeShared
        ? sql`${jobs.ingredientIconJobs} is not null`
        : sql`not jsonb_path_exists(${jobs.ingredientIconJobs}, '$[*].cacheKey')`,
    )).orderBy(jobs.puzzleDate);
}

export async function storeIngredientIconEntries(
  database: FoodleDatabase, model: string, entries: NewIngredientIconEntry[],
) {
  await database.insert(cache).values(entries.map((row) => ({ ...row, pixelModel: model })))
    .onConflictDoNothing({ target: [cache.pixelModel, cache.ingredientKey] });
}

export async function claimCachedIngredientIcon(
  database: FoodleDatabase, entry: CachedIngredientIcon, now: Date,
) {
  const leaseToken = randomUUID();
  const [claimed] = await database.update(cache).set({
    leaseToken,
    leaseUntil: sql`clock_timestamp() + ${leaseMs} * interval '1 millisecond'`,
  }).where(and(
    cacheEntry(entry.pixelModel, entry.ingredientKey),
    eq(cache.generationId, entry.generationId),
    isNull(cache.imageUrl),
    isNull(cache.failure),
    or(isNull(cache.nextCheckAt), lte(cache.nextCheckAt, now)),
    or(isNull(cache.leaseUntil), sql`${cache.leaseUntil} <= clock_timestamp()`),
  )).returning();
  return claimed && { ...claimed, leaseToken };
}

export async function saveCachedIngredientIcon(
  database: FoodleDatabase, claim: CachedIngredientIcon & { leaseToken: string }, result: IngredientIconJob,
) {
  const [saved] = await database.update(cache).set({
    providerRequestId: result.providerRequestId ?? null,
    imageUrl: result.imageUrl ?? null,
    nextCheckAt: result.nextCheckAt === undefined ? null : new Date(result.nextCheckAt),
    failure: result.failure ?? null,
    leaseToken: null,
    leaseUntil: null,
  }).where(and(
    cacheEntry(claim.pixelModel, claim.ingredientKey),
    eq(cache.generationId, claim.generationId),
    eq(cache.leaseToken, claim.leaseToken),
    sql`${cache.leaseUntil} > clock_timestamp()`,
  )).returning();
  return saved;
}

export async function retryCachedIngredientIcon(
  database: FoodleDatabase, model: string, key: string, generationId: string, failure: IconFailure,
  replacementId: string | undefined,
) {
  // Retrying another date that saw this same failure must keep any already-opened replacement.
  await database.update(cache).set({
    failure: null,
    nextCheckAt: null,
    ...(replacementId && { generationId: replacementId, providerRequestId: null }),
  }).where(and(
    cacheEntry(model, key),
    eq(cache.generationId, generationId),
    eq(cache.failure, failure),
  ));
}
