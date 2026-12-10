import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";

import { MAX_REGENERATION_SEED } from "@/entities/puzzle/model/blueprint";
import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs, dailyPuzzleCombinationImages as images,
  dailyPuzzleReviews as reviews, dailyPuzzles as puzzles, gameSessions, imageCache,
  type DailyPuzzle, type DailyPuzzleAuthoring, type PuzzleReviewBackup,
} from "@/server/db/schema";
import { PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import { HOUR_MS, toKstDate } from "@/shared/lib/kst-date";

import { randomGenerationSeed } from "./generation-seed";
import { dbAfter } from "./authoring-lease";
import { hasPublicationIngredientFiles, hasSealedBatch, newDeadline, retryFailedVisualReview, sealedBlueprint } from "./authoring-service";
import {
  buildRepairBatchBody, deleteCombinationImages, isReadyCombinationImage,
  loadCombinationImages, submissionKey, validCombinationInputs,
} from "./daily-combination-images";
import { buildBlueprintRecipe, validateDailyPuzzleBlueprint, validateSavedDailyPuzzleBlueprint } from "./daily-puzzle-blueprint";
import { isBlueprintMenu, lockMenuPlanningDate, MenuPlanningError, restorePlannedMenu } from "./menu-planning";
import { lockMenuReservations } from "./menu-reservation";
import { clearReviewLease, getPuzzleReview, recordReviewEvent, reviewDate } from "./puzzle-review-state";
import { isStaticIngredientCatalogVersion } from "./static-ingredient-catalog";
import { PLACEMENT_REVIEW_PROFILE, restartVisualReview } from "./visual-review-state";

type Review = typeof reviews.$inferSelect;
export type PuzzleReviewAction =
  | { action: "hold" | "confirm" | "restore" | "repairMissing" | "resume" }
  | { action: "replaceImage"; comboKey: string }
  | { action: "regenerate"; blueprint: unknown; seed: number };

export class PuzzleReviewError extends Error {
  constructor(readonly code: "date_started" | "review_conflict" | "draft_unavailable" | "review_required" |
    "invalid_blueprint" | "repair_in_progress" | "nothing_to_repair" | "backup_unavailable") {
    super(code);
  }
}

const unpublished = { status: "draft" as const, autoPublishedAt: null, adminPublishedAt: null,
  reviewEvidence: null, reviewedAt: null };
const clearJobLease = { leaseToken: null, leaseUntil: null };

function jobsOn(date: string) {
  return eq(jobs.puzzleDate, date);
}

async function lockPuzzle(tx: FoodleDatabase, date: string) {
  const [puzzle] = await tx.select().from(puzzles).where(eq(puzzles.puzzleDate, date)).for("update");
  return puzzle;
}

async function assertMutable(tx: FoodleDatabase, date: string, puzzle: DailyPuzzle | undefined, now: Date) {
  const today = toKstDate(now);
  if (date < today || (date === today && puzzle?.status === "published")) {
    throw new PuzzleReviewError("date_started");
  }
  if (puzzle && await tx.query.gameSessions.findFirst({
    columns: { id: true }, where: eq(gameSessions.puzzleId, puzzle.id),
  })) throw new PuzzleReviewError("date_started");
}

function nativeJob(job: DailyPuzzleAuthoring | undefined, puzzle?: DailyPuzzle): DailyPuzzleAuthoring {
  if (!job || job.imageMode !== PRECOMPUTED_IMAGE_MODE || job.status === "occupied" ||
      (puzzle && job.puzzleId !== puzzle.id)) throw new PuzzleReviewError("draft_unavailable");
  return job;
}

async function prepareBackup(tx: FoodleDatabase, review: Review, job: DailyPuzzleAuthoring, puzzle?: DailyPuzzle) {
  if (review.backup || !puzzle || !await hasSealedBatch(tx, job, puzzle)) return review.backup;
  const [images, cache] = await Promise.all([
    loadCombinationImages(tx, job.puzzleDate),
    tx.select().from(imageCache).where(eq(imageCache.puzzleId, puzzle.id)),
  ]);
  // JSON stores timestamps as strings. Keep the original puzzle and cache identities with the asset URLs.
  return JSON.parse(JSON.stringify({ job, puzzle, images, cache })) as PuzzleReviewBackup;
}

async function enterHold(tx: FoodleDatabase, review: Review, job: DailyPuzzleAuthoring, puzzle?: DailyPuzzle) {
  const backup = await prepareBackup(tx, review, job, puzzle);
  if (puzzle?.status === "published") {
    await tx.update(puzzles).set({ status: "draft", updatedAt: dbAfter(0) }).where(eq(puzzles.id, puzzle.id));
    await tx.update(jobs).set(unpublished).where(jobsOn(job.puzzleDate));
  }
  await tx.update(reviews).set({ held: true, backup }).where(reviewDate(job.puzzleDate));
}

async function resetGeneration(
  tx: FoodleDatabase, job: DailyPuzzleAuthoring, puzzle: DailyPuzzle | undefined, changes: PgUpdateSetSource<typeof jobs>,
) {
  const date = job.puzzleDate;
  await tx.update(jobs).set({
    ...unpublished, ...clearJobLease,
    status: "pending", puzzleId: null, failure: null,
    recipe: null, blueprint: null, recipeSource: null, menuName: null, menuNameEn: null, blueprintRecovery: null, blueprintSavedAt: null,
    generationId: randomUUID(), startBody: null, providerRequestId: null, targetImageUrl: null,
    imageBatchModelId: null, imageProjectId: null, imageBatchSubmitBody: null, imageBatchSubmitKey: null,
    imageBatchProviderId: null, imageBatchRetry: null, imageBatchReadyAt: null,
    nextCheckAt: dbAfter(0), deadlineAt: newDeadline(job.ingredientCatalogVersion), startedAt: dbAfter(0),
    ...changes,
  }).where(jobsOn(date));
  await deleteCombinationImages(tx, date);
  if (puzzle) await tx.delete(puzzles).where(eq(puzzles.id, puzzle.id));
  await tx.update(reviews).set({
    repair: null, nextCheckAt: null, assetChecks: null, ...clearReviewLease,
  }).where(reviewDate(date));
}

async function publishReviewed(
  tx: FoodleDatabase, job: DailyPuzzleAuthoring, puzzle: DailyPuzzle | undefined, clock: () => Date,
) {
  if (!puzzle || puzzle.status !== "draft" || job.status !== "draft" || !await hasSealedBatch(tx, job, puzzle) ||
      !await hasPublicationIngredientFiles(job, puzzle)) {
    throw new PuzzleReviewError("draft_unavailable");
  }
  await assertMutable(tx, job.puzzleDate, puzzle, clock());
  await tx.update(puzzles).set({ status: "published", updatedAt: dbAfter(0) }).where(eq(puzzles.id, puzzle.id));
  await tx.update(jobs).set({ status: "published", adminPublishedAt: dbAfter(0) }).where(jobsOn(job.puzzleDate));
  await tx.update(reviews).set({
    held: false, backup: null, repair: null, nextCheckAt: null, ...clearReviewLease,
  }).where(reviewDate(job.puzzleDate));
}

function timestamps(backup: PuzzleReviewBackup) {
  const date = (value: string | null) => value === null ? null : new Date(value);
  const job = backup.job;
  return {
    job: {
      ...job, visualReview: job.visualReview ?? null, startedAt: date(job.startedAt), updatedAt: new Date(job.updatedAt),
      blueprintSavedAt: date(job.blueprintSavedAt), imageBatchReadyAt: date(job.imageBatchReadyAt),
      imageNextSubmitAt: date(job.imageNextSubmitAt), nextCheckAt: new Date(job.nextCheckAt),
      deadlineAt: new Date(job.deadlineAt), leaseUntil: date(job.leaseUntil), reviewedAt: date(job.reviewedAt),
      autoPublishedAt: date(job.autoPublishedAt), adminPublishedAt: date(job.adminPublishedAt),
    },
    puzzle: {
      ...backup.puzzle, ingredientCatalogVersion: backup.puzzle.ingredientCatalogVersion ?? null,
      createdAt: new Date(backup.puzzle.createdAt), updatedAt: new Date(backup.puzzle.updatedAt),
    },
    images: backup.images.map((image) => ({
      ...image, readyAt: date(image.readyAt), acceptedAt: date(image.acceptedAt),
      firstSubmittedAt: date(image.firstSubmittedAt), lastSubmittedAt: date(image.lastSubmittedAt),
      nextCheckAt: new Date(image.nextCheckAt),
    })),
    cache: backup.cache.map((image) => ({
      ...image, deadlineAt: new Date(image.deadlineAt), nextCheckAt: new Date(image.nextCheckAt),
      leaseUntil: date(image.leaseUntil),
    })),
  };
}

async function restoreBackup(
  tx: FoodleDatabase, review: Review, puzzle: DailyPuzzle | undefined, clock: () => Date,
) {
  if (!review.backup) throw new PuzzleReviewError("backup_unavailable");
  const date = review.puzzleDate;
  const backup = timestamps(review.backup);
  await lockMenuReservations(tx);
  const revision = await restorePlannedMenu(tx, date, backup.job, backup.puzzle);
  await tx.update(jobs).set({ ...unpublished, status: "pending", failure: null, puzzleId: null, ...clearJobLease })
    .where(jobsOn(date));
  if (puzzle) await tx.delete(puzzles).where(eq(puzzles.id, puzzle.id));
  await deleteCombinationImages(tx, date);
  const [restored] = await tx.insert(puzzles).values({ ...backup.puzzle, status: "draft" }).returning();
  const [job] = await tx.update(jobs).set({
    ...backup.job, ...unpublished, ...clearJobLease, menuPlanRevision: revision, puzzleId: restored.id,
  }).where(jobsOn(date)).returning();
  await tx.insert(images).values(backup.images);
  await tx.insert(imageCache).values(backup.cache);
  await publishReviewed(tx, job, restored, clock);
  await tx.update(reviews).set({ assetChecks: null }).where(reviewDate(date));
  return job.generationId;
}

async function queueImageRepair(
  tx: FoodleDatabase, review: Review, job: DailyPuzzleAuthoring, puzzle: DailyPuzzle | undefined,
  comboKey: string | undefined,
) {
  const blueprint = sealedBlueprint(job);
  if (!blueprint || (!comboKey && !job.imageBatchProviderId) || job.imageBatchRetry) throw new PuzzleReviewError("draft_unavailable");
  const rows = await loadCombinationImages(tx, job.puzzleDate);
  const inputs = validCombinationInputs(job, blueprint, rows);
  const selected = comboKey
    ? rows.filter((row) => row.comboKey === comboKey && isReadyCombinationImage(row))
    : rows.filter((row) => row.confirmedMissing && row.failure === "leesfield_failed" && row.imageUrl === null);
  if (!selected.length || selected.some((row) => !inputs.has(row.comboKey))) {
    throw new PuzzleReviewError("nothing_to_repair");
  }
  if (comboKey && (!puzzle || !await hasSealedBatch(tx, job, puzzle))) throw new PuzzleReviewError("draft_unavailable");
  if (!comboKey && (job.status !== "failed" || job.failure !== "leesfield_failed")) throw new PuzzleReviewError("draft_unavailable");
  await enterHold(tx, review, job, puzzle);
  const id = randomUUID();
  const comboKeys = selected.map((row) => row.comboKey).sort();
  const body = buildRepairBatchBody(job, inputs, comboKeys);
  await tx.update(reviews).set({
    repair: { id, generationId: job.generationId, body, key: submissionKey(job.puzzleDate, id, body),
      comboKeys, replacement: comboKey !== undefined, deadlineAt: await repairDeadline(tx) },
    nextCheckAt: dbAfter(0), ...clearReviewLease,
  }).where(reviewDate(job.puzzleDate));
}

const repairDeadlineMs = 2 * HOUR_MS;

async function repairDeadline(tx: FoodleDatabase) {
  const { rows: [row] } = await tx.execute<{ deadline: number }>(sql`
    select (extract(epoch from ${dbAfter(repairDeadlineMs)}) * 1000)::double precision as deadline
  `);
  return new Date(row.deadline).toISOString();
}

async function resumeReview(tx: FoodleDatabase, review: Review, job: DailyPuzzleAuthoring) {
  if (review.repair) {
    if (!review.repair.failure) throw new PuzzleReviewError("repair_in_progress");
    const { failure: _failure, ...repair } = review.repair;
    await tx.update(reviews).set({
      repair: { ...repair, deadlineAt: await repairDeadline(tx) }, nextCheckAt: dbAfter(0),
    }).where(reviewDate(job.puzzleDate));
    return;
  }
  if (job.status !== "failed") throw new PuzzleReviewError("draft_unavailable");
  if (job.failure === "visual_quality_failed") {
    await retryFailedVisualReview(tx, job);
    return;
  }
  await tx.update(jobs).set({
    status: "pending", failure: null, ...clearJobLease, deadlineAt: newDeadline(job.ingredientCatalogVersion),
    nextCheckAt: sql`greatest(${jobs.nextCheckAt}, clock_timestamp())`,
    ...(job.blueprintRecovery && !job.blueprint
      ? { blueprintRecovery: { ...job.blueprintRecovery, excludedMenuIds: [] } } : {}),
  }).where(jobsOn(job.puzzleDate));
}

async function changeReview(
  tx: FoodleDatabase, review: Review, input: PuzzleReviewAction, job: DailyPuzzleAuthoring,
  puzzle: DailyPuzzle | undefined, clock: () => Date,
) {
  const { action } = input;
  if (action === "hold") {
    await enterHold(tx, review, job, puzzle);
  } else if (action === "restore") {
    if (!review.held) throw new PuzzleReviewError("review_required");
    return restoreBackup(tx, review, puzzle, clock);
  } else if (action === "resume") {
    if (!review.held) throw new PuzzleReviewError("review_required");
    await resumeReview(tx, review, job);
  } else {
    if (review.repair && !(action === "regenerate" && review.repair.failure)) {
      throw new PuzzleReviewError("repair_in_progress");
    }
    if (action === "replaceImage" || action === "repairMissing") {
      await queueImageRepair(tx, review, job, puzzle, action === "replaceImage" ? input.comboKey : undefined);
    } else {
      if (!review.held) throw new PuzzleReviewError("review_required");
      if (action === "confirm") {
        await publishReviewed(tx, job, puzzle, clock);
      } else if (action === "regenerate") {
        const source = job.recipeSource;
        const version = job.ingredientCatalogVersion;
        if (!isBlueprintMenu(source) || !isStaticIngredientCatalogVersion(version)) throw new PuzzleReviewError("invalid_blueprint");
        const authoredTitle = sealedBlueprint(job)?.dishNameKo;
        const options = {
          visualQuality: true, placementLayout: job.visualReview?.profile === PLACEMENT_REVIEW_PROFILE || undefined,
        };
        const validated = validateDailyPuzzleBlueprint(input.blueprint, job.puzzleDate, [source], version, options) ??
          (authoredTitle && validateSavedDailyPuzzleBlueprint(input.blueprint, job.puzzleDate, source, authoredTitle, version, options));
        const blueprint = validated && { ...validated, dishNameKo: source.menuName };
        const recipe = blueprint && buildBlueprintRecipe(blueprint, undefined, version);
        if (!blueprint || !recipe || !Number.isInteger(input.seed) || input.seed < 0 || input.seed > MAX_REGENERATION_SEED) {
          throw new PuzzleReviewError("invalid_blueprint");
        }
        await enterHold(tx, review, job, puzzle);
        await resetGeneration(tx, job, puzzle, {
          blueprint, recipe, recipeSource: source, menuName: source.menuName, menuNameEn: source.menuNameEn,
          generationSeed: input.seed, blueprintSavedAt: dbAfter(0),
          visualReview: restartVisualReview(job, 0, blueprint.placementPositionsEn ? PLACEMENT_REVIEW_PROFILE : undefined),
        });
      }
    }
  }
  return undefined;
}

export async function updatePuzzleReview(
  database: FoodleDatabase, date: string, version: string | null, input: PuzzleReviewAction, clock = () => new Date(),
) {
  const result = await database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [currentJob] = await tx.select().from(jobs).where(jobsOn(date)).for("update");
    const puzzle = await lockPuzzle(tx, date);
    const oldReview = await getPuzzleReview(tx, date);
    if ((oldReview?.version ?? null) !== version) return { error: new PuzzleReviewError("review_conflict") };
    if (!currentJob) return { error: new PuzzleReviewError("draft_unavailable") };
    const [created] = oldReview ? [] : await tx.insert(reviews).values({ puzzleDate: date }).returning();
    const review = oldReview ?? created;
    try {
      const generationId = await tx.transaction(async (operation) => {
        await assertMutable(operation, date, puzzle, clock());
        const job = nativeJob(currentJob, puzzle);
        const restored = await changeReview(operation, review, input, job, puzzle, clock);
        await assertMutable(operation, date, puzzle, clock());
        await operation.update(reviews).set({ version: randomUUID() }).where(reviewDate(date));
        const next = await operation.query.dailyPuzzleAuthoring.findFirst({ where: jobsOn(date) });
        return restored ?? next?.generationId ?? job.generationId;
      });
      await recordReviewEvent(tx, date, input.action, generationId);
      return { ok: true };
    } catch (error) {
      if (!(error instanceof PuzzleReviewError)) throw error;
      await recordReviewEvent(tx, date, input.action, currentJob.generationId, error.code);
      return { error };
    }
  });
  if (result.error) throw result.error;
}

export async function switchStartedPuzzleMenu(tx: FoodleDatabase, input: {
  date: string; job: DailyPuzzleAuthoring | undefined; puzzleId: string | undefined; selection: { revision: number }; version: string | null;
}) {
  const { date, selection } = input;
  const puzzle = input.puzzleId ? await lockPuzzle(tx, date) : undefined;
  try {
    const job = nativeJob(input.job, puzzle);
    if (!isStaticIngredientCatalogVersion(job.ingredientCatalogVersion)) throw new PuzzleReviewError("draft_unavailable");
    if (puzzle && await tx.query.gameSessions.findFirst({ columns: { id: true }, where: eq(gameSessions.puzzleId, puzzle.id) })) {
      throw new PuzzleReviewError("date_started");
    }
    const existing = await getPuzzleReview(tx, date);
    if ((existing?.version ?? null) !== input.version) throw new MenuPlanningError("revision_conflict");
    if (existing?.repair && !existing.repair.failure) throw new PuzzleReviewError("repair_in_progress");
    const [created] = existing ? [] : await tx.insert(reviews).values({ puzzleDate: date }).returning();
    await enterHold(tx, existing ?? created, job, puzzle);
    await resetGeneration(tx, job, puzzle, {
      generationSeed: randomGenerationSeed(), menuPlanRevision: selection.revision,
      visualReview: restartVisualReview(job, 0, PLACEMENT_REVIEW_PROFILE),
    });
    await tx.update(reviews).set({ version: randomUUID() }).where(reviewDate(date));
    const next = await tx.query.dailyPuzzleAuthoring.findFirst({ where: jobsOn(date) });
    await recordReviewEvent(tx, date, "switchMenu", next!.generationId);
  } catch (error) {
    if (error instanceof PuzzleReviewError) throw new MenuPlanningError(
      error.code === "date_started" ? "date_started" : "authoring_started",
    );
    throw error;
  }
}
