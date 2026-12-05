import { randomUUID } from "node:crypto";

import { INGREDIENT_CANDIDATE_COUNT } from "@/entities/puzzle/model/game-rules";
import type { FoodleDatabase } from "@/server/db/client";
import {
  getLeesfieldAssetHost,
  isLeesfieldPixelAssetUrl,
} from "@/server/generation/image-profile";
import { LEESFIELD_POLL_INTERVAL_MS, Leesfield, LeesfieldError } from "@/server/generation/leesfield";
import { ingredientLabels } from "@/server/public-puzzle-slots";

import { findCatalogLegacyKeys } from "./ingredient-catalog";
import {
  claimCachedIngredientIcon,
  findCachedIngredientIcons,
  findLegacyIngredientIconSnapshots,
  retryCachedIngredientIcon,
  saveCachedIngredientIcon,
  storeIngredientIconEntries,
  type CachedIngredientIcon,
  type NewIngredientIconEntry,
} from "./ingredient-icon-cache";
import { ingredientIconKey } from "./ingredient-icon-key";
import { type AuthoredRecipe } from "./recipe-contract";

const batchSize = 4;
const inspectionFailures = {
  provider_failed: "leesfield_failed",
  invalid_result: "leesfield_url",
  invalid_status: "leesfield_status",
} as const;

export type IconFailure = typeof inspectionFailures[keyof typeof inspectionFailures] | "leesfield_request";

export type IngredientIconJob = {
  ingredientId: string;
  cacheKey?: string;
  // A pending pre-catalog cache entry retains its original lease and request until it is ready.
  canonicalKey?: string;
  generationId: string;
  startBody: string;
  providerRequestId?: string;
  imageUrl?: string;
  nextCheckAt?: number;
  failure?: IconFailure;
};

function pixelIngredients(recipe: AuthoredRecipe) {
  const pool = recipe.publicData.ingredientPool;
  const prompts = recipe.ingredientPixelPrompts;
  const keys = recipe.ingredientKeys;
  if (pool?.length !== INGREDIENT_CANDIDATE_COUNT || !prompts ||
    new Set(pool.map(({ id }) => id)).size !== INGREDIENT_CANDIDATE_COUNT ||
    Object.keys(prompts).length !== INGREDIENT_CANDIDATE_COUNT ||
    !pool.every(({ id }) => Object.hasOwn(prompts, id) && prompts[id]) ||
    (keys && (Object.keys(keys).length !== INGREDIENT_CANDIDATE_COUNT ||
      !pool.every(({ id }) => Object.hasOwn(keys, id) && /^[a-z]+(-[a-z0-9]+)*$/.test(keys[id])) ||
      new Set(Object.values(keys)).size !== INGREDIENT_CANDIDATE_COUNT))) {
    return undefined;
  }
  return pool.map(({ id }) => ({ id, prompt: prompts[id] }));
}

export async function prepareIngredientIconJobs(
  database: FoodleDatabase, provider: Leesfield, model: string, seed: number,
  recipe: AuthoredRecipe, signal: AbortSignal,
): Promise<IngredientIconJob[] | undefined> {
  const ingredients = pixelIngredients(recipe);
  if (!ingredients) return undefined;

  const labels = ingredientLabels(recipe.publicData);
  const candidates = ingredients.map(({ id, prompt }) => ({
    id, prompt, key: recipe.ingredientKeys?.[id] ?? ingredientIconKey(labels.get(id)!),
  }));
  if (candidates.some(({ key }) => !key)) return undefined;
  const promptsByKey = new Map<string, string>();
  for (const { key, prompt } of candidates) {
    if (!promptsByKey.has(key)) promptsByKey.set(key, prompt);
  }

  // Use a consistent insert order across dates even when their candidates are shuffled.
  const keys = [...promptsByKey.keys()].sort();
  const entries = await findCachedIngredientIcons(database, model, keys);
  const uncached = keys.filter((key) => !entries.has(key));
  const aliases = recipe.ingredientKeys && uncached.length
    ? await findCatalogLegacyKeys(database, new Map(candidates
      .filter(({ key }) => !entries.has(key)).map(({ id, key }) => [key, labels.get(id)!])))
    : new Map(uncached.map((key) => [key, [key]]));
  const oldCache = recipe.ingredientKeys
    ? await findCachedIngredientIcons(database, model, [...new Set([...aliases.values()].flat())])
    : new Map<string, CachedIngredientIcon>();
  const pending = new Map<string, CachedIngredientIcon>();
  const imports: NewIngredientIconEntry[] = [];
  for (const [key, legacyKeys] of aliases) {
    const matches = legacyKeys.flatMap((alias) => {
      const entry = oldCache.get(alias);
      return entry ? [entry] : [];
    });
    const ready = matches.find(({ imageUrl }) => isPublishableIcon(imageUrl));
    if (ready) {
      imports.push(readyEntry(key, ready, ready.imageUrl!));
      aliases.delete(key);
    } else {
      const active = matches.find(({ imageUrl, failure }) => !imageUrl && !failure);
      if (active) pending.set(key, active);
    }
  }
  imports.push(...await legacyCacheEntries(database, model, aliases, recipe.ingredientKeys !== undefined));
  for (const [key, entry] of await importIngredientIcons(database, model, imports)) entries.set(key, entry);

  const missing = keys.filter((key) => !entries.has(key) && !pending.has(key));
  if (missing.length) {
    const inputs = await provider.preparePixelIcons(model, missing.map((key) => ({
      prompt: promptsByKey.get(key)!, seed,
    })), signal);
    await storeIngredientIconEntries(database, model, missing.map((ingredientKey, index) => ({
      ingredientKey, startBody: JSON.stringify(inputs[index]),
    })));
    // A concurrent date may have prepared a different prompt for the same ingredient.
    const prepared = await findCachedIngredientIcons(database, model, missing);
    for (const [key, entry] of prepared) entries.set(key, entry);
  }

  return candidates.map(({ id, key }) => {
    const activeLegacy = pending.get(key);
    return activeLegacy && !entries.has(key)
      ? cachedSnapshot(id, activeLegacy, key)
      : cachedSnapshot(id, sharedEntry(entries, key));
  });
}

function readyEntry(
  ingredientKey: string, { generationId, startBody, providerRequestId }: CachedIngredientIcon | IngredientIconJob,
  imageUrl: string,
): NewIngredientIconEntry {
  return { ingredientKey, generationId, startBody, providerRequestId, imageUrl };
}

async function importIngredientIcons(database: FoodleDatabase, model: string, entries: NewIngredientIconEntry[]) {
  if (!entries.length) return new Map<string, CachedIngredientIcon>();
  entries.sort((first, second) => first.ingredientKey.localeCompare(second.ingredientKey, "en"));
  await storeIngredientIconEntries(database, model, entries);
  return findCachedIngredientIcons(database, model, entries.map(({ ingredientKey }) => ingredientKey));
}

async function legacyCacheEntries(
  database: FoodleDatabase, model: string, wanted: Map<string, string[]>, includeShared: boolean,
) {
  if (!wanted.size) return [];
  const keyByAlias = new Map([...wanted].flatMap(([key, aliases]) => aliases.map((alias) => [alias, key])));
  const found: NewIngredientIconEntry[] = [];
  const snapshots = await findLegacyIngredientIconSnapshots(database, model, includeShared);
  for (const { recipe, icons, puzzleIcons } of snapshots) {
    if (!recipe || !icons) continue;
    const sealed = completedIngredientIcons(recipe, icons);
    if (!sealed || !puzzleIcons || Object.keys(puzzleIcons).length !== INGREDIENT_CANDIDATE_COUNT ||
      icons.some(({ ingredientId }) => sealed[ingredientId] !== puzzleIcons[ingredientId])) continue;

    const labels = ingredientLabels(recipe.publicData);
    for (const icon of icons) {
      const { ingredientId, cacheKey } = icon;
      const key = recipe.ingredientKeys?.[ingredientId] ??
        keyByAlias.get(cacheKey ?? ingredientIconKey(labels.get(ingredientId)!));
      if (!key || !icon.startBody || !wanted.delete(key)) continue;
      found.push(readyEntry(key, icon, sealed[ingredientId]));
    }
    if (!wanted.size) break;
  }
  return found;
}

function isPublishableIcon(url: unknown): url is string {
  return isLeesfieldPixelAssetUrl(url, getLeesfieldAssetHost());
}

function sharedEntry(entries: Map<string, CachedIngredientIcon>, key: string) {
  const entry = entries.get(key);
  if (!entry) throw new Error("Missing prepared ingredient icon cache entry.");
  return entry;
}

function cachedSnapshot(
  ingredientId: string, entry: CachedIngredientIcon, canonicalKey?: string,
): IngredientIconJob {
  const { ingredientKey, generationId, startBody, providerRequestId, imageUrl, nextCheckAt } = entry;
  const validUrl = isPublishableIcon(imageUrl);
  const failure = imageUrl && !validUrl ? "leesfield_url" : entry.failure;
  return {
    ingredientId,
    cacheKey: ingredientKey,
    ...(canonicalKey && { canonicalKey }),
    generationId,
    startBody,
    ...(providerRequestId && { providerRequestId }),
    ...(validUrl && { imageUrl }),
    ...(nextCheckAt && { nextCheckAt: nextCheckAt.getTime() }),
    ...(failure && { failure }),
  };
}

export function completedIngredientIcons(recipe: AuthoredRecipe, jobs: IngredientIconJob[] | null) {
  const ingredients = pixelIngredients(recipe);
  if (!ingredients || jobs?.length !== INGREDIENT_CANDIDATE_COUNT) return undefined;
  const byId = new Map(jobs.map((job) => [job.ingredientId, job]));
  const icons: Record<string, string> = {};
  for (const { id } of ingredients) {
    const job = byId.get(id);
    if (!job?.providerRequestId || job.failure || !isPublishableIcon(job.imageUrl)) {
      return undefined;
    }
    icons[id] = job.imageUrl;
  }
  return icons;
}

function afterPollInterval() {
  return Date.now() + LEESFIELD_POLL_INTERVAL_MS;
}

function workKey(job: IngredientIconJob) {
  return job.cacheKey ? `cache:${job.cacheKey}` : `daily:${job.ingredientId}`;
}

async function advanceIcon(provider: Leesfield, job: IngredientIconJob, signal: AbortSignal): Promise<IngredientIconJob> {
  try {
    if (!job.providerRequestId) {
      const started = await provider.start(job.startBody, job.generationId, signal);
      if (started.status === "failed" || started.status === "cancelled") {
        return { ...job, providerRequestId: started.requestId, failure: "leesfield_failed" };
      }
      return { ...job, providerRequestId: started.requestId, nextCheckAt: afterPollInterval() };
    }
    const result = await provider.inspect(job.providerRequestId, signal, true);
    if (result.status === "ready") return { ...job, imageUrl: result.imageUrl };
    if (result.status === "pending") return { ...job, nextCheckAt: afterPollInterval() };
    return { ...job, failure: inspectionFailures[result.reason] };
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    if (error.retryAt) return { ...job, nextCheckAt: error.retryAt.getTime() };
    return { ...job, failure: "leesfield_request" };
  }
}

export async function advanceIngredientIconJobs(
  database: FoodleDatabase, provider: Leesfield, model: string, jobs: IngredientIconJob[], signal: AbortSignal,
) {
  const keys = new Set(jobs.flatMap((job) => job.cacheKey && !job.imageUrl ? [job.cacheKey] : []));
  const entries = await findCachedIngredientIcons(database, model, [...keys]);
  // Once a date has an icon URL, keep the snapshot through cache replacement and publication.
  const current = jobs.map((job) => job.cacheKey && !job.imageUrl
    ? cachedSnapshot(job.ingredientId, sharedEntry(entries, job.cacheKey), job.canonicalKey)
    : job);
  const now = Date.now();
  const due = current.some((job) => job.failure) ? [] : current
    .filter((job) => !job.imageUrl && !job.failure && (job.nextCheckAt ?? 0) <= now)
    .sort((first, second) => (first.nextCheckAt ?? 0) - (second.nextCheckAt ?? 0));
  const unique = [...new Map(due.map((job) => [workKey(job), job])).values()];
  // Submit unstarted icons first so a slow render cannot delay submission of the rest.
  const toStart = unique.filter((job) => !job.providerRequestId);
  const batch = (toStart.length ? toStart : unique).slice(0, batchSize);
  const results = await Promise.all(batch.map(async (job) => {
    if (!job.cacheKey) return advanceIcon(provider, job, signal);
    const claim = await claimCachedIngredientIcon(database, sharedEntry(entries, job.cacheKey), new Date(now));
    if (claim) {
      const result = await advanceIcon(provider, cachedSnapshot(job.ingredientId, claim, job.canonicalKey), signal);
      const saved = await saveCachedIngredientIcon(database, claim, result);
      if (saved) return cachedSnapshot(job.ingredientId, saved, job.canonicalKey);
    }
    return { ...job, nextCheckAt: afterPollInterval() };
  }));
  const updates = new Map(results.map((job) => [workKey(job), job]));
  const updated = current.map((job) => {
    if (job.imageUrl) return job;
    const update = updates.get(workKey(job));
    return update ? { ...update, ingredientId: job.ingredientId } : job;
  });
  const imports = updated.flatMap((job) =>
    job.canonicalKey && job.imageUrl ? [readyEntry(job.canonicalKey, job, job.imageUrl)] : []);
  const imported = await importIngredientIcons(database, model, imports);
  const ingredientIconJobs = updated.map((job) => {
    const canonical = job.canonicalKey && imported.get(job.canonicalKey);
    return canonical && isPublishableIcon(canonical.imageUrl) ? cachedSnapshot(job.ingredientId, canonical) : job;
  });
  const failure = updated.find((job) => job.failure)?.failure;
  const nextCheckAt = Math.min(...updated.filter((job) => !job.imageUrl).map((job) => job.nextCheckAt ?? now));
  return {
    ingredientIconJobs,
    ...(failure ? { failure, status: "failed" as const } : {}),
    nextCheckAt: new Date(Number.isFinite(nextCheckAt) ? Math.max(now, nextCheckAt) : now),
  };
}

function confirmedFailure(failure: IconFailure) {
  return failure === "leesfield_failed" || failure === "leesfield_url";
}

export async function retryIngredientIconJobs(database: FoodleDatabase, model: string, jobs: IngredientIconJob[]) {
  const failures = new Map(jobs.flatMap(({ cacheKey, failure, generationId }) =>
    cacheKey && failure ? [[cacheKey, { failure, generationId }]] : []));
  const keys = [...failures.keys()].sort();
  for (const key of keys) {
    const { failure, generationId } = failures.get(key)!;
    await retryCachedIngredientIcon(database, model, key, generationId, failure,
      confirmedFailure(failure) ? randomUUID() : undefined);
  }
  const entries = await findCachedIngredientIcons(database, model, keys);

  return jobs.map((job) => {
    if (!job.failure) return job;
    if (job.cacheKey) return cachedSnapshot(job.ingredientId, sharedEntry(entries, job.cacheKey), job.canonicalKey);
    const { failure, nextCheckAt: _nextCheckAt, ...saved } = job;
    // Ambiguous failures keep the request key and any known receipt.
    if (!confirmedFailure(failure)) return saved;
    const { providerRequestId: _providerRequestId, ...prepared } = saved;
    return { ...prepared, generationId: randomUUID() };
  });
}
