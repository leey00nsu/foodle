import { desc, eq } from "drizzle-orm";

import { INGREDIENT_COMBINATION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { PuzzleAssetCheck, PuzzleReviewDetail, ReviewCombination } from "@/entities/puzzle/model/puzzle-review";
import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs, dailyPuzzleReviewEvents as events, dailyPuzzles as puzzles,
  dailyPuzzleReviews as reviews,
} from "@/server/db/schema";
import { getLeesfieldAssetHost, isLeesfieldAssetUrl, PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import { completedPuzzleRecipe, publicPuzzleOptions } from "@/server/public-puzzle-slots";
import { toKstDate } from "@/shared/lib/kst-date";

import { sealedBlueprint } from "./authoring-service";
import { resolveBlueprintIngredientCatalogVersion } from "./daily-puzzle-blueprint";
import { isReadyCombinationImage, loadCombinationImages, planImages, validCombinationInputs } from "./daily-combination-images";
import { lockMenuPlanningDate } from "./menu-planning";
import { getPuzzleReview, recordReviewEvent } from "./puzzle-review-state";
import { staticIngredientForKey } from "./static-ingredient-catalog";

function reviewRecipe({ publicData, answerRecipe }: Pick<typeof puzzles.$inferSelect, "publicData" | "answerRecipe">) {
  const { title, slots, distractors } = completedPuzzleRecipe(publicData, answerRecipe);
  return {
    recipe: {
      title,
      slots: slots.map(({ slotId, slotLabel, optionId, optionLabel }) => ({ slotId, slotLabel, optionId, optionLabel })),
      distractors: distractors?.map(({ id, label }) => ({ id, label })),
    },
    options: publicPuzzleOptions(publicData),
  };
}

async function readDate(tx: FoodleDatabase, date: string) {
  const job = await tx.query.dailyPuzzleAuthoring.findFirst({ where: eq(jobs.puzzleDate, date) });
  const puzzle = await tx.query.dailyPuzzles.findFirst({ where: eq(puzzles.puzzleDate, date) });
  const review = await getPuzzleReview(tx, date);
  const blueprint = job && sealedBlueprint(job);
  const catalogVersion = blueprint && resolveBlueprintIngredientCatalogVersion(blueprint);
  const plan = blueprint && planImages(blueprint);
  const combinations: ReviewCombination[] = [];
  let readyCount = 0;
  let missingCount = 0;
  if (job && blueprint && catalogVersion && plan && job.imageMode === PRECOMPUTED_IMAGE_MODE) {
    const work = await loadCombinationImages(tx, date);
    const rows = new Map(work.map((row) => [row.comboKey, row]));
    const inputs = validCombinationInputs(job, blueprint, work);
    const checks = new Map(review?.assetChecks?.map((check) => [check.comboKey, check]));
    const replacements = new Set(review?.repair?.comboKeys);
    const ready = work.filter((row) => inputs.has(row.comboKey) && isReadyCombinationImage(row));
    const uniqueUrls = new Set<string>(), uniqueRequests = new Set<string>();
    const duplicateUrls = new Set<string>(), duplicateRequests = new Set<string>();
    for (const { imageUrl, providerRequestId } of ready) {
      if (uniqueUrls.has(imageUrl!)) duplicateUrls.add(imageUrl!);
      if (uniqueRequests.has(providerRequestId!)) duplicateRequests.add(providerRequestId!);
      uniqueUrls.add(imageUrl!);
      uniqueRequests.add(providerRequestId!);
    }
    for (const [comboKey, keys] of plan.ingredients) {
      const row = rows.get(comboKey);
      const validRequest = inputs.has(comboKey);
      const validAsset = !!row && validRequest && isReadyCombinationImage(row) &&
        !duplicateUrls.has(row.imageUrl) && !duplicateRequests.has(row.providerRequestId);
      const missing = row?.confirmedMissing && validRequest;
      const imageUrl = validAsset ? row.imageUrl : null;
      const check = checks.get(comboKey);
      let status: ReviewCombination["status"] = "waiting";
      if (replacements.has(comboKey)) status = review?.repair?.failure ? "failed" : "replacing";
      else if (missing) status = "missing";
      else if (row?.failure || (row && !validRequest) || (row?.imageUrl && !validAsset)) status = "failed";
      else if (validAsset) status = "ready";
      if (validAsset) readyCount++;
      if (missing) missingCount++;
      combinations.push({
        comboKey, ingredients: keys.map((key) => staticIngredientForKey(key, catalogVersion)?.label ?? key),
        answer: comboKey === plan.answerKey, status, imageUrl,
        assetCheck: check && check.imageUrl === imageUrl ? check : null,
      });
    }
  }
  const visualReview = job?.visualReview;
  const visualReviewReason = visualReview?.stage === "remainder"
    ? visualReview.verdict.reason
    : visualReview?.rejection?.verdict.reason ?? null;
  return { job, puzzle, review, blueprint, readyCount, missingCount, combinations, visualReviewReason };
}

const REVIEW_HISTORY_LIMIT = 30;

export async function getPuzzleReviewDetail(database: FoodleDatabase, date: string, now = new Date()): Promise<PuzzleReviewDetail> {
  return database.transaction(async (tx) => {
    const { job, puzzle, review, blueprint, readyCount, missingCount, combinations, visualReviewReason } = await readDate(tx, date);
    const history = await tx.select().from(events).where(eq(events.puzzleDate, date))
      .orderBy(desc(events.occurredAt)).limit(REVIEW_HISTORY_LIMIT);
    const today = toKstDate(now);
    const native = job?.imageMode === PRECOMPUTED_IMAGE_MODE && job.status !== "occupied" &&
      (!puzzle || puzzle.id === job.puzzleId);
    const mutable = native && (date > today || (date === today && puzzle?.status !== "published"));
    const phase = review?.repair ? review.repair.failure ? "repairFailed" : "repairing"
      : job?.status === "failed" ? "failed" : puzzle ? "complete" : job?.imageBatchProviderId ? "generating"
        : job?.imageBatchModelId ? "queued" : blueprint ? "blueprintReady" : job ? "blueprint" : "waiting";
    const storedRecipe = puzzle ?? job?.recipe;
    const answerImage = combinations.find(({ answer }) => answer);
    return {
      version: review?.version ?? null, held: review?.held ?? false, phase, native, mutable,
      blueprint, seed: puzzle?.generationSeed ?? job?.generationSeed,
      sourceUrl: job?.recipeSource && "sourceUrl" in job.recipeSource ? job.recipeSource.sourceUrl : undefined,
      updatedAt: job?.updatedAt ?? puzzle?.updatedAt, failure: review?.repair?.failure ?? job?.failure,
      targetImageUrl: puzzle?.targetImageUrl ?? answerImage?.imageUrl ?? job?.targetImageUrl,
      resultRecipe: storedRecipe && reviewRecipe(storedRecipe),
      hasBackup: !!review?.backup, hasRepair: !!review?.repair,
      canConfirm: mutable && !!review?.held && !review.repair && readyCount === INGREDIENT_COMBINATION_COUNT && !!puzzle,
      canResume: mutable && !!review?.held && (review.repair ? !!review.repair.failure : job?.status === "failed"),
      canReplace: mutable && !review?.repair && !!puzzle && readyCount === INGREDIENT_COMBINATION_COUNT,
      canRepairMissing: mutable && !review?.repair && job?.failure === "leesfield_failed" && missingCount > 0,
      visualReviewReason, missingCount, readyCount, answerReady: !!answerImage?.imageUrl, combinations, history,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}

export async function getReviewCombinations(database: FoodleDatabase, date: string): Promise<ReviewCombination[]> {
  return (await getPuzzleReviewImages(database, date)).combinations;
}

export async function getPuzzleReviewImages(database: FoodleDatabase, date: string) {
  return database.transaction(async (tx) => {
    const { job, combinations, visualReviewReason } = await readDate(tx, date);
    return { combinations, failure: job?.failure ?? null, visualReviewReason };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}


const checkTimeoutMs = 15_000;
const parallelChecks = 12;
const assetRequestTimeoutMs = 3_000;

export async function checkPuzzleAssets(
  database: FoodleDatabase, date: string, comboKey?: string, fetchAsset = fetch,
) {
  const combinations = await getReviewCombinations(database, date);
  const targets = combinations.filter((row) => !comboKey || row.comboKey === comboKey)
    .flatMap(({ comboKey, imageUrl }) => isLeesfieldAssetUrl(
      imageUrl, getLeesfieldAssetHost(),
    ) ? [{ comboKey, imageUrl }] : []);
  if (targets.length === 0) return 0;

  const overall = AbortSignal.timeout(checkTimeoutMs);
  const results: PuzzleAssetCheck[] = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(parallelChecks, targets.length) }, async () => {
    while (cursor < targets.length && !overall.aborted) {
      const target = targets[cursor++];
      const checkedAt = new Date().toISOString();
      let status: PuzzleAssetCheck["status"] = "unverified";
      try {
        const response = await fetchAsset(target.imageUrl, {
          method: "HEAD", redirect: "error", cache: "no-store",
          signal: AbortSignal.any([overall, AbortSignal.timeout(assetRequestTimeoutMs)]),
        });
        if (response.ok && response.headers.get("content-type")?.toLowerCase().startsWith("image/")) status = "reachable";
        else if (response.status === 404 || response.status === 410) status = "missing";
      } catch {
        // Network failures and redirects are inconclusive.
      }
      results.push({ ...target, checkedAt, status });
    }
  }));

  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select({ generationId: jobs.generationId }).from(jobs)
      .where(eq(jobs.puzzleDate, date)).for("update");
    if (!job) return 0;
    const active = new Map((await loadCombinationImages(tx, date)).map(({ comboKey, imageUrl }) => [comboKey, imageUrl]));
    const matching = results.filter((check) => active.get(check.comboKey) === check.imageUrl);
    if (!matching.length) return 0;
    const review = await getPuzzleReview(tx, date);
    const checks = new Map(review?.assetChecks?.map((check) => [check.comboKey, check]));
    for (const check of matching) {
      const old = checks.get(check.comboKey);
      if (!old || old.imageUrl !== check.imageUrl || old.checkedAt <= check.checkedAt) checks.set(check.comboKey, check);
    }
    const assetChecks = [...checks.values()];
    await tx.insert(reviews).values({ puzzleDate: date, assetChecks })
      .onConflictDoUpdate({ target: reviews.puzzleDate, set: { assetChecks } });
    await recordReviewEvent(tx, date, "checkAssets", job.generationId);
    return matching.length;
  });
}
