import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { and, eq, gte, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs, dailyPuzzleCombinationImages as images,
  dailyPuzzleReviews as reviews, dailyPuzzles as puzzles, imageCache,
  type AuthoringFailure, type DailyPuzzleAuthoring, type PuzzleImageRepair,
} from "@/server/db/schema";
import { getLeesfieldAssetHost, isLeesfieldAssetUrl } from "@/server/generation/image-profile";
import { Leesfield, LeesfieldError, LEESFIELD_POLL_INTERVAL_MS } from "@/server/generation/leesfield";
import { toKstDate } from "@/shared/lib/kst-date";

import { dbAfter } from "./authoring-lease";
import { hasSealedBatch, newDeadline, sealedBlueprint } from "./authoring-service";
import { createCombinationBatchRetryKey, MAX_COMBINATION_BATCH_IMAGE_ATTEMPTS } from "./combination-image-policy";
import { buildRepairBatchBody, loadCombinationImages, planImages, validCombinationInputs } from "./daily-combination-images";
import { lockMenuPlanningDate } from "./menu-planning";
import { OpenAIRecipeClient, OpenAIRecipeError } from "./openai-recipe";
import { clearReviewLease, recordReviewEvent, reviewDate } from "./puzzle-review-state";
import type { ApprovedVisualReviewState } from "./visual-review-state";

type Review = typeof reviews.$inferSelect;
type RepairLease = { date: string; token: string; repair: PuzzleImageRepair };
type RepairAsset = { comboKey: string; requestId: string; imageUrl: string; attempt: number };
type RepairReview = { previous: ApprovedVisualReviewState; next: ApprovedVisualReviewState };
type Outcome = { repair: PuzzleImageRepair; due: Date | ReturnType<typeof dbAfter> | null } |
  { assets: RepairAsset[]; visualReview?: RepairReview };
const repairRequestTimeoutMs = 25_000;
const repairLeaseMs = 35_000;
const replacementRequestTimeoutMs = 70_000;
const replacementLeaseMs = 85_000;
const pollDelay = LEESFIELD_POLL_INTERVAL_MS;

export async function heldPuzzleDates(database: FoodleDatabase, today: string) {
  const rows = await database.select({ date: reviews.puzzleDate }).from(reviews)
    .where(and(gte(reviews.puzzleDate, today), eq(reviews.held, true)));
  return rows.map(({ date }) => date);
}

async function claimRepair(database: FoodleDatabase, date: string, clock: () => Date): Promise<RepairLease | undefined> {
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    if (date < toKstDate(clock())) return;
    const deadline = sql`(${reviews.repair}->>'deadlineAt')::timestamptz`;
    const [row] = await tx.select({
      repair: reviews.repair, expired: sql<boolean>`${deadline} <= clock_timestamp()`,
    }).from(reviews).where(and(
      reviewDate(date), eq(reviews.held, true),
      sql`(${reviews.repair}->>'failure') is null
        and least(${reviews.nextCheckAt}, ${deadline}) <= clock_timestamp()`,
      sql`(${reviews.leaseUntil} is null or ${reviews.leaseUntil} <= clock_timestamp())`,
    )).for("update");
    if (!row?.repair) return;
    if (row.expired) {
      await tx.update(reviews).set({
        repair: { ...row.repair, failure: "deadline" }, nextCheckAt: null, ...clearReviewLease,
      }).where(reviewDate(date));
      await recordReviewEvent(tx, date, "imageRepairFailed", row.repair.generationId, "deadline");
      return;
    }
    const token = randomUUID();
    await tx.update(reviews).set({ leaseToken: token, leaseUntil: sql`least(${dbAfter(row.repair.replacement ? replacementLeaseMs : repairLeaseMs)}, ${deadline})` })
      .where(reviewDate(date));
    return { date, token, repair: row.repair };
  });
}

function fail(repair: PuzzleImageRepair, failure: AuthoringFailure): Outcome {
  return { repair: { ...repair, failure }, due: null };
}

async function requestRepair(lease: RepairLease, provider: Leesfield, signal: AbortSignal): Promise<Outcome> {
  const { repair } = lease;
  try {
    if (!repair.batchId) {
      const batchId = await provider.startBatch(repair.body, repair.key, signal);
      return { repair: { ...repair, batchId }, due: dbAfter(pollDelay) };
    }
    if (repair.retry) {
      const { key, items } = repair.retry;
      const results = await provider.retryBatch(repair.batchId, items.map(({ comboKey }) => comboKey), key, signal);
      const accepted = new Set(results.filter(({ status }) => status === "accepted").map(({ comboKey }) => comboKey));
      const attempts = { ...repair.attempts };
      for (const { comboKey, attempt } of items) {
        if (accepted.has(comboKey)) attempts[comboKey] = attempt;
      }
      const { retry: _retry, ...next } = repair;
      return { repair: { ...next, attempts }, due: dbAfter(pollDelay) };
    }

    const items = await provider.inspectBatch(repair.batchId, new Set(repair.comboKeys), signal);
    const retries = items.filter((item) => item.status === "failed" && item.retryable && item.attempt < MAX_COMBINATION_BATCH_IMAGE_ATTEMPTS &&
      item.attempt > (repair.attempts?.[item.comboKey] ?? 0));
    if (retries.length) {
      return { repair: { ...repair, retry: { key: createCombinationBatchRetryKey(), items: retries
        .map(({ comboKey, attempt }) => ({ comboKey, attempt })).sort((a, b) => a.comboKey.localeCompare(b.comboKey)) } },
      due: dbAfter(0) };
    }
    if (items.some((item) => item.status === "failed" && (!item.retryable || item.attempt >= MAX_COMBINATION_BATCH_IMAGE_ATTEMPTS))) {
      return fail(repair, "leesfield_failed");
    }
    if (items.some(({ status }) => status !== "completed")) return { repair, due: dbAfter(pollDelay) };
    const assetHost = getLeesfieldAssetHost();
    const assets: RepairAsset[] = [];
    for (const { comboKey, requestId, images, attempt } of items) {
      const imageUrl = images?.find(({ url }) => isLeesfieldAssetUrl(url, assetHost))?.url;
      if (!imageUrl || !requestId?.trim()) return fail(repair, imageUrl ? "leesfield_status" : "leesfield_url");
      assets.push({ comboKey, requestId, imageUrl, attempt });
    }
    return { assets };
  } catch (error) {
    if (!(error instanceof LeesfieldError)) throw error;
    if (error.retryAt && (repair.batchId || error.httpStatus !== 400)) return { repair, due: error.retryAt };
    // An incomplete snapshot or a missing batch response does not authorize fresh work.
    if (repair.batchId && (error.httpStatus === undefined || error.httpStatus === 404)) {
      return { repair, due: dbAfter(pollDelay) };
    }
    return fail(repair, error.httpStatus === 403 ? "leesfield_project" :
      repair.batchId ? "leesfield_status" : "leesfield_request");
  }
}

async function reviewReplacedAssets(
  database: FoodleDatabase, lease: RepairLease, outcome: Extract<Outcome, { assets: RepairAsset[] }>,
  openai: OpenAIRecipeClient, signal: AbortSignal,
): Promise<Outcome> {
  if (!lease.repair.replacement) return outcome;
  const job = await database.query.dailyPuzzleAuthoring.findFirst({
    where: and(eq(jobs.puzzleDate, lease.date), eq(jobs.generationId, lease.repair.generationId)),
  });
  const previous = job?.visualReview;
  if (!job || previous?.stage !== "remainder") return outcome;
  const replacement = outcome.assets[0];
  if (!replacement || !previous.preview.assets.some(({ comboKey }) => comboKey === replacement.comboKey)) return outcome;
  const blueprint = sealedBlueprint(job);
  if (!blueprint) return fail(lease.repair, "combination_prompts_invalid");
  const assets = previous.preview.assets.map((asset) => asset.comboKey === replacement.comboKey
    ? { comboKey: replacement.comboKey, providerRequestId: replacement.requestId, imageUrl: replacement.imageUrl }
    : asset);
  try {
    const verdict = await openai.reviewBlueprintImages(job.openaiModel, blueprint, assets, signal);
    if (!verdict.passed) return fail(lease.repair, "visual_quality_failed");
    const next = { ...previous, preview: { ...previous.preview, assets }, verdict };
    return { ...outcome, visualReview: { previous, next } };
  } catch (error) {
    if (!(error instanceof OpenAIRecipeError)) throw error;
    return error.retryable ? { repair: lease.repair, due: dbAfter(pollDelay) } : fail(lease.repair, error.reason);
  }
}

async function applyRepair(
  tx: FoodleDatabase, review: Review, job: DailyPuzzleAuthoring, repair: PuzzleImageRepair, assets: RepairAsset[], visualReview?: RepairReview,
) {
  const date = job.puzzleDate;
  const blueprint = sealedBlueprint(job);
  const plan = blueprint && planImages(blueprint);
  if (!blueprint || !plan || !repair.batchId) throw new LeesfieldError();

  const rows = await loadCombinationImages(tx, date);
  const inputs = validCombinationInputs(job, blueprint, rows);
  if (repair.comboKeys.some((key) => !inputs.has(key)) ||
      repair.body !== buildRepairBatchBody(job, inputs, repair.comboKeys)) throw new LeesfieldError();
  const existing = [...rows, ...(review.backup?.images ?? [])];
  const urls = new Set(existing.map((row) => row.imageUrl));
  const ids = new Set(existing.map((row) => row.providerRequestId));
  for (const asset of assets) {
    if (urls.has(asset.imageUrl) || ids.has(asset.requestId)) throw new LeesfieldError();
    urls.add(asset.imageUrl);
    ids.add(asset.requestId);
  }
  if (repair.replacement && (assets.length !== 1 || !job.puzzleId || job.status !== "draft")) throw new LeesfieldError();
  if (!repair.replacement && job.status !== "failed") throw new LeesfieldError();

  for (const { comboKey, requestId, imageUrl, attempt } of assets) {
    const generationId = randomUUID();
    const [row] = await tx.update(images).set({
      generationId, generation: attempt, providerRequestId: requestId, imageUrl, readyAt: dbAfter(0),
      replacementBatchId: repair.batchId, confirmedMissing: false, failure: null, batchRetryAttempt: null,
    }).where(and(eq(images.puzzleDate, date), eq(images.comboKey, comboKey))).returning();
    if (!row) throw new LeesfieldError();
    if (job.puzzleId && repair.replacement) {
      await tx.update(imageCache).set({ generationId, imageUrl, providerRequestId: requestId })
        .where(and(eq(imageCache.puzzleId, job.puzzleId), eq(imageCache.comboKey, comboKey)));
      if (comboKey === plan.answerKey) {
        await tx.update(puzzles).set({ targetImageUrl: imageUrl, updatedAt: dbAfter(0) }).where(eq(puzzles.id, job.puzzleId));
        await tx.update(jobs).set({ targetImageUrl: imageUrl, providerRequestId: requestId, generationId })
          .where(eq(jobs.puzzleDate, date));
      }
    }
  }
  if (repair.replacement) {
    if (visualReview) {
      if (!isDeepStrictEqual(job.visualReview, visualReview.previous)) throw new LeesfieldError();
      await tx.update(jobs).set({ visualReview: visualReview.next }).where(eq(jobs.puzzleDate, date));
    }
    const current = await tx.query.dailyPuzzleAuthoring.findFirst({ where: eq(jobs.puzzleDate, date) });
    const puzzle = await tx.query.dailyPuzzles.findFirst({ where: eq(puzzles.puzzleDate, date) });
    if (!current || !puzzle || !await hasSealedBatch(tx, current, puzzle)) throw new LeesfieldError();
  } else {
    await tx.update(jobs).set({
      status: "pending", failure: null, nextCheckAt: dbAfter(0), deadlineAt: newDeadline(job.ingredientCatalogVersion),
    }).where(eq(jobs.puzzleDate, date));
  }
  await tx.update(reviews).set({
    version: randomUUID(), repair: null, nextCheckAt: null, ...clearReviewLease,
    assetChecks: review.assetChecks?.filter(({ comboKey }) => !repair.comboKeys.includes(comboKey)) ?? null,
  }).where(reviewDate(date));
  await recordReviewEvent(tx, date, repair.replacement ? "replaceImageCompleted" : "repairMissingCompleted", job.generationId);
}

export async function progressPuzzleImageRepair(
  database: FoodleDatabase, date: string, clock = () => new Date(), openai = new OpenAIRecipeClient(),
) {
  const lease = await claimRepair(database, date, clock);
  if (!lease) return;
  const signal = AbortSignal.timeout(lease.repair.replacement ? replacementRequestTimeoutMs : repairRequestTimeoutMs);
  const providerResult = await requestRepair(lease, new Leesfield(), signal);
  const outcome = "assets" in providerResult ? await reviewReplacedAssets(database, lease, providerResult, openai, signal) : providerResult;
  await database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select().from(jobs).where(eq(jobs.puzzleDate, date)).for("update");
    const [review] = await tx.select().from(reviews).where(and(
      reviewDate(date), eq(reviews.held, true), eq(reviews.leaseToken, lease.token),
      sql`${reviews.leaseUntil} > clock_timestamp()`,
    )).for("update");
    if (!review?.repair || review.repair.id !== lease.repair.id ||
        !job || job.generationId !== lease.repair.generationId || date < toKstDate(clock())) return;
    let result = outcome;
    if ("assets" in result) {
      const { assets, visualReview } = result;
      try {
        await tx.transaction(async (apply) => {
          await applyRepair(apply, review, job, lease.repair, assets, visualReview);
          // A slow write must also satisfy the lease and KST fence at settlement.
          const { rows: [fence] } = await apply.execute<{ active: boolean }>(
            sql`select ${review.leaseUntil?.toISOString()}::timestamptz > clock_timestamp() as active`,
          );
          if (!fence.active || date < toKstDate(clock())) throw new LeesfieldError();
        });
        return;
      } catch (error) {
        if (!(error instanceof LeesfieldError)) throw error;
        result = fail(lease.repair, "combination_prompts_invalid");
      }
    }
    if (!("repair" in result)) return;
    const [updated] = date < toKstDate(clock()) ? [] : await tx.update(reviews)
      .set({ repair: result.repair, nextCheckAt: result.due, ...clearReviewLease })
      .where(and(reviewDate(date), eq(reviews.leaseToken, lease.token), sql`${reviews.leaseUntil} > clock_timestamp()`))
      .returning({ date: reviews.puzzleDate });
    if (updated && result.repair.failure) {
      await recordReviewEvent(tx, date, "imageRepairFailed", job.generationId, result.repair.failure);
    }
  });
}
