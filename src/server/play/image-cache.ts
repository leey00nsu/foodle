import { createHash, randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import type { CookSelection } from "@/entities/puzzle";
import type { FoodleDatabase } from "@/server/db/client";
import { imageCache, pendingCooks, type DailyPuzzle, type ImageCache } from "@/server/db/schema";
import {
  composePuzzleFoodTagPrompt,
  FOOD_TAG_PROMPT_VERSION,
  INGREDIENT_POOL_FOOD_TAG_PROMPT_VERSION,
  SHARED_FOOD_TAG_PROMPT_VERSION,
  THREE_SLOT_FOOD_TAG_PROMPT_VERSION,
} from "@/server/generation/food-tag-prompt";
import type { LeesfieldImageInput } from "@/server/generation/image-profile";
import {
  LEESFIELD_POLL_INTERVAL_MS,
  Leesfield,
  LeesfieldError,
} from "@/server/generation/leesfield";

import { normalizeSelections } from "./cook-input";

const GENERATION_DEADLINE_MS = 120_000;
const LEASE_MS = 12_000;
const REQUEST_TIMEOUT_MS = 8_000;

type Generation = Pick<ImageCache, "id" | "generationId">;
type Lease = ImageCache & { leaseToken: string; leaseUntil: Date };
type CacheUpdate = Partial<Pick<ImageCache,
  "status" | "imageUrl" | "providerRequestId" | "nextCheckAt" | "startBody"
>>;

function generationFields() {
  const now = Date.now();
  return {
    status: "pending" as const,
    generationId: randomUUID(),
    imageUrl: null,
    providerRequestId: null,
    startBody: null,
    deadlineAt: new Date(now + GENERATION_DEADLINE_MS),
    nextCheckAt: new Date(now),
    leaseToken: null,
    leaseUntil: null,
  };
}

export function imageComboKey(
  selections: readonly CookSelection[],
  basePromptEn?: string | null,
  fixedFoodTagsEn?: readonly string[] | null,
  isIngredientPool = false,
) {
  const orderedIds = normalizeSelections(selections).map(({ slotId, optionId }) => [slotId, optionId]);
  const legacyCombo = basePromptEn == null
    ? [FOOD_TAG_PROMPT_VERSION, orderedIds]
    : [SHARED_FOOD_TAG_PROMPT_VERSION, orderedIds, basePromptEn];
  const version = isIngredientPool ? INGREDIENT_POOL_FOOD_TAG_PROMPT_VERSION : THREE_SLOT_FOOD_TAG_PROMPT_VERSION;
  const combo = isIngredientPool || (selections.length === 3 && fixedFoodTagsEn != null)
    ? [version, orderedIds, basePromptEn, fixedFoodTagsEn]
    : legacyCombo;
  return createHash("sha256").update(JSON.stringify(combo)).digest("hex");
}

export async function getOrCreateImageCache(
  tx: FoodleDatabase,
  puzzle: Pick<DailyPuzzle, "id" | "publicData" | "basePromptEn" | "fixedFoodTagsEn">,
  selections: CookSelection[],
) {
  const { id: puzzleId, basePromptEn, fixedFoodTagsEn } = puzzle;
  const comboKey = imageComboKey(selections, basePromptEn, fixedFoodTagsEn, puzzle.publicData.ingredientPool !== undefined);
  const filter = and(eq(imageCache.puzzleId, puzzleId), eq(imageCache.comboKey, comboKey));

  const [inserted] = await tx.insert(imageCache)
    .values({ puzzleId, comboKey, ...generationFields() })
    .onConflictDoNothing({ target: [imageCache.puzzleId, imageCache.comboKey] })
    .returning();
  if (inserted) return { cache: inserted, isNewGeneration: true };

  const [cache] = await tx.select().from(imageCache).where(filter).for("update");
  const expired = cache.status === "pending" && cache.deadlineAt.getTime() <= Date.now();
  if (cache.status !== "failed" && !expired) return { cache, isNewGeneration: false };

  // 만료된 세대의 제출은 실패로 남기고 새 제출만 새 세대에 연결한다.
  if (expired) await failPendingCooks(tx, cache);

  const [next] = await tx.update(imageCache)
    .set(generationFields())
    .where(eq(imageCache.id, cache.id))
    .returning();
  return { cache: next, isNewGeneration: true };
}

function generationFilter(generation: Generation) {
  return and(eq(imageCache.id, generation.id), eq(imageCache.generationId, generation.generationId));
}

async function failPendingCooks(tx: FoodleDatabase, generation: Generation) {
  await tx.update(pendingCooks).set({ failed: true }).where(and(
    eq(pendingCooks.cacheId, generation.id),
    eq(pendingCooks.generationId, generation.generationId),
  ));
}

async function claimLease(database: FoodleDatabase, generation: Generation): Promise<Lease | undefined> {
  return database.transaction(async (tx) => {
    const filter = generationFilter(generation);
    const [cache] = await tx.select().from(imageCache).where(filter).for("update");
    if (!cache || cache.status !== "pending") return undefined;

    const now = Date.now();
    if (cache.deadlineAt.getTime() <= now) {
      await tx.update(imageCache)
        .set({ status: "failed", startBody: null, leaseToken: null, leaseUntil: null })
        .where(filter);
      await failPendingCooks(tx, generation);
      return undefined;
    }
    if (cache.nextCheckAt.getTime() > now || (cache.leaseUntil && cache.leaseUntil.getTime() > now)) {
      return undefined;
    }

    const lease = {
      leaseToken: randomUUID(),
      leaseUntil: new Date(Math.min(now + LEASE_MS, cache.deadlineAt.getTime())),
    };
    await tx.update(imageCache).set(lease).where(filter);
    return { ...cache, ...lease };
  });
}

function activeLease(lease: Lease) {
  return and(
    generationFilter(lease),
    eq(imageCache.status, "pending"),
    eq(imageCache.leaseToken, lease.leaseToken),
    sql`${imageCache.leaseUntil} > clock_timestamp()`,
  );
}

async function finishCheck(database: FoodleDatabase, lease: Lease, update: CacheUpdate) {
  await database.transaction(async (tx) => {
    const [updated] = await tx.update(imageCache)
      .set({ ...update, leaseToken: null, leaseUntil: null })
      .where(activeLease(lease))
      .returning({ id: imageCache.id });
    if (updated && update.status === "failed") await failPendingCooks(tx, lease);
  });
}

async function checkProvider(
  database: FoodleDatabase,
  lease: Lease,
  puzzle: DailyPuzzle,
  selections: CookSelection[],
  signal: AbortSignal,
): Promise<CacheUpdate | undefined> {
  const provider = new Leesfield();
  const nextCheckAt = () => new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS);

  if (lease.providerRequestId) {
    const result = await provider.status(lease.providerRequestId, signal);
    return result.status === "pending" ? { nextCheckAt: nextCheckAt() } : result;
  }

  let body = lease.startBody;
  if (body === null) {
    const prompt = composePuzzleFoodTagPrompt(
      puzzle.publicData, selections, puzzle.optionPrompts, puzzle.basePromptEn, puzzle.fixedFoodTagsEn,
    );
    const model = puzzle.generationModelId ?? puzzle.generationModel;
    if (!model || !puzzle.generationOutput || !prompt) {
      throw new LeesfieldError();
    }

    const dynamicParams: LeesfieldImageInput["dynamicParams"] = {
      ...puzzle.generationOutput,
      prompt,
      seed: puzzle.generationSeed,
      randomize_seed: false,
      enhance: "Off",
    };
    const input = puzzle.generationModelId == null
      ? await provider.prepare(model, dynamicParams, signal)
      : await provider.prepareById(model, dynamicParams, signal);

    body = JSON.stringify(input);
    // 응답 유실 시 다음 소유자가 직렬화된 본문을 그대로 재전송한다.
    const [saved] = await database.update(imageCache)
      .set({ startBody: body })
      .where(activeLease(lease))
      .returning({ id: imageCache.id });
    if (!saved) return undefined;
  }

  const started = await provider.start(body, lease.generationId, signal);
  if (started.status === "failed" || started.status === "cancelled") {
    return { status: "failed", providerRequestId: started.requestId, startBody: null };
  }
  return { providerRequestId: started.requestId, startBody: null, nextCheckAt: nextCheckAt() };
}

export async function advanceGeneration(
  database: FoodleDatabase,
  generation: Generation,
  puzzle: DailyPuzzle,
  selections: CookSelection[],
) {
  const lease = await claimLease(database, generation);
  if (!lease) return;

  const budget = Math.min(REQUEST_TIMEOUT_MS, lease.leaseUntil.getTime() - Date.now());
  if (budget <= 0) return;

  let update: CacheUpdate | undefined;
  try {
    update = await checkProvider(database, lease, puzzle, selections, AbortSignal.timeout(budget));
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    update = error.retryAt
      ? { nextCheckAt: new Date(Math.min(error.retryAt.getTime(), lease.deadlineAt.getTime())) }
      : { status: "failed", startBody: null };
  }

  if (update) await finishCheck(database, lease, update);
}

export async function countImageUse(tx: FoodleDatabase, cacheId: string) {
  await tx.update(imageCache)
    .set({ useCount: sql`${imageCache.useCount} + 1` })
    .where(eq(imageCache.id, cacheId));
}
