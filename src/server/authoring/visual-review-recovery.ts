import { isDeepStrictEqual } from "node:util";
import { and, eq, gte, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs, dailyPuzzleCombinationImages as images, dailyPuzzles,
  type DailyPuzzleAuthoring, type DailyPuzzleCombinationImage,
} from "@/server/db/schema";
import { PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import { toKstDate } from "@/shared/lib/kst-date";

import { activeAuthoringLease, dbAfter, type AuthoringLease } from "./authoring-lease";
import { selectVisualWinner, storedVisualVerdict } from "./blueprint-visual-quality";
import {
  deleteCombinationImages, loadCombinationImages, promoteApprovedVisualReview, readyVisualReviewImages, validCombinationInputs,
} from "./daily-combination-images";
import { lockMenuPlanningDate } from "./menu-planning";
import { getPuzzleReview } from "./puzzle-review-state";
import { sealedBlueprint } from "./sealed-blueprint";
import {
  PLACEMENT_REVIEW_PROFILE, restartVisualReview, type PreviewVisualReview, type VisualGeneration,
  type VisualReviewRejection, type VisualSnapshot,
} from "./visual-review-state";

function generationFields(job: VisualGeneration): VisualGeneration {
  const { blueprint, recipe, recipeSource, generationId, generationSeed, generationModel, generationOutput,
    imageProjectId, imageBatchModelId, imageBatchSubmitBody, imageBatchSubmitKey, imageBatchProviderId } = job;
  return { blueprint, recipe, recipeSource, generationId, generationSeed, generationModel, generationOutput,
    imageProjectId, imageBatchModelId, imageBatchSubmitBody, imageBatchSubmitKey, imageBatchProviderId };
}

export function visualSnapshot(job: DailyPuzzleAuthoring, rows: DailyPuzzleCombinationImage[]): VisualSnapshot {
  const ordered = [...rows].sort((a, b) => a.comboKey.localeCompare(b.comboKey));
  return { generation: generationFields(job), rows: JSON.parse(JSON.stringify(ordered)) };
}

function restoreRows(snapshot: VisualSnapshot) {
  const date = (value: string | null) => value === null ? null : new Date(value);
  return snapshot.rows.map((row) => ({
    ...row, readyAt: date(row.readyAt), acceptedAt: date(row.acceptedAt), nextCheckAt: new Date(row.nextCheckAt),
    firstSubmittedAt: date(row.firstSubmittedAt), lastSubmittedAt: date(row.lastSubmittedAt),
  }));
}

function candidate(job: DailyPuzzleAuthoring, rejection: VisualReviewRejection, snapshot: VisualSnapshot) {
  // A historical JSON snapshot is evidence, never a source of arbitrary job updates.
  try {
    const generation = generationFields(snapshot.generation);
    if (!isDeepStrictEqual(generation.recipeSource, job.recipeSource) || !generation.imageBatchProviderId?.trim()) return;
    const restored = { ...job, ...generation };
    const blueprint = sealedBlueprint(restored);
    if (!blueprint?.placementPositionsEn) return;
    const rows = restoreRows(snapshot);
    const photos = readyVisualReviewImages(restored, blueprint, rows);
    const verdict = storedVisualVerdict(rejection.verdict, blueprint);
    if (!photos || !verdict || verdict.passed || !isDeepStrictEqual(photos, rejection.images) ||
        validCombinationInputs(restored, blueprint, rows).size !== rows.length) return;
    const previewKeys = new Set(photos.map(({ comboKey }) => comboKey));
    if (rows.some((row) => row.failure || row.confirmedMissing ||
        [row.nextCheckAt, row.readyAt, row.firstSubmittedAt, row.lastSubmittedAt, row.acceptedAt]
          .some((value) => value && !Number.isFinite(value.getTime())) ||
        (!previewKeys.has(row.comboKey) && (row.imageUrl || row.readyAt || row.providerRequestId ||
          row.submitAttempts || row.acceptedAt || row.replacementBatchId)))) return;
    return {
      generation, generationId: generation.generationId, attempt: rejection.attempt, rows,
      blueprint, images: photos, rejection: verdict,
    };
  } catch {
    // Malformed legacy JSON cannot supply a candidate.
    return;
  }
}

export function visualCandidates(job: DailyPuzzleAuthoring, rows: DailyPuzzleCombinationImage[]) {
  const review = job.visualReview;
  if (review?.stage !== "preview" || review.profile !== PLACEMENT_REVIEW_PROFILE ||
      review.rejection?.attempt !== review.attempt || job.imageMode !== PRECOMPUTED_IMAGE_MODE) return [];
  const result = [];
  // Only the immediately preceding correction pair belongs to this run. Never infer an older blueprint.
  const original = review.attempt === 1 && Array.isArray(review.priorRejections) && review.priorRejections.at(-1);
  if (original && original.attempt === 0 && original.snapshot?.generation &&
      original.generationId !== job.generationId && original.generationId === original.snapshot.generation.generationId &&
      original.preview?.body === original.snapshot.generation.imageBatchSubmitBody &&
      original.preview?.key === original.snapshot.generation.imageBatchSubmitKey &&
      original.preview?.providerId === original.snapshot.generation.imageBatchProviderId) {
    const saved = candidate(job, original, original.snapshot);
    if (saved) result.push(saved);
  }
  const active = visualSnapshot(job, rows);
  if (!review.rejection.snapshot || isDeepStrictEqual(active, review.rejection.snapshot)) {
    const current = candidate(job, review.rejection, active);
    if (current) result.push(current);
  }
  return result;
}

export const missingVisualEvidence: NonNullable<PreviewVisualReview["reassessment"]> = {
  candidates: [], winner: null, reason: "missing_evidence",
};

export async function visualRecoveryDates(database: FoodleDatabase, today: string) {
  const rows = await database.select({ date: jobs.puzzleDate }).from(jobs).where(and(
    gte(jobs.puzzleDate, today),
    sql`${jobs.visualReview}->>'profile' = ${PLACEMENT_REVIEW_PROFILE}`,
    sql`((${jobs.failure} = 'visual_quality_failed' and ${jobs.visualReview}->'reassessment' is null)
      or (${jobs.status} in ('pending', 'draft') and ${jobs.visualReview}->>'recovery' = 'true'))`,
  ));
  return rows.map(({ date }) => date);
}

// A hold blocks starting recovery and public release, but an already started recovery
// must still be able to finish preparing a draft for manual confirmation.
async function canRecover(tx: FoodleDatabase, date: string, clock: () => Date, started = false) {
  if (date < toKstDate(clock()) || (!started && (await getPuzzleReview(tx, date))?.held)) return false;
  return !await tx.query.dailyPuzzles.findFirst({ columns: { id: true }, where: eq(dailyPuzzles.puzzleDate, date) });
}

// Reopen only a failed legacy placement review. The ordinary worker claims and retries its provider call.
export async function recoverFailedVisualReview(database: FoodleDatabase, date: string, now?: Date) {
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select().from(jobs).where(eq(jobs.puzzleDate, date)).for("update");
    const review = job?.visualReview;
    if (job?.status !== "failed" || job.failure !== "visual_quality_failed" || review?.stage !== "preview" ||
        review.profile !== PLACEMENT_REVIEW_PROFILE || review.reassessment || review.recovery ||
        !await canRecover(tx, date, () => now ?? new Date())) return false;
    const rows = await loadCombinationImages(tx, date);
    if (!review.rejection || !visualCandidates(job, rows).length) {
      await tx.update(jobs).set({ visualReview: { ...review, reassessment: missingVisualEvidence } })
        .where(eq(jobs.puzzleDate, date));
      return false;
    }
    await tx.update(jobs).set({
      status: "pending", failure: null, deadlineAt: dbAfter(2 * 60 * 60_000), nextCheckAt: dbAfter(0),
      visualReview: { ...review, recovery: true,
        rejection: { ...review.rejection, snapshot: review.rejection.snapshot ?? visualSnapshot(job, rows) } },
    }).where(eq(jobs.puzzleDate, date));
    return true;
  });
}

export async function promoteVisualWinner(database: FoodleDatabase, lease: AuthoringLease, clock: () => Date) {
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, lease.puzzleDate);
    const [owner] = await tx.select().from(jobs).where(activeAuthoringLease(lease)).for("update");
    const review = owner?.visualReview;
    if (!owner || review?.stage !== "preview" || !review.reassessment?.winner ||
        !isDeepStrictEqual(review, lease.visualReview) || (review.recovery && !await canRecover(tx, owner.puzzleDate, clock, true))) {
      return false;
    }
    const candidates = visualCandidates(owner, await loadCombinationImages(tx, owner.puzzleDate));
    const evaluated = review.reassessment.candidates;
    if (evaluated.length !== candidates.length || !evaluated.every((entry, index) =>
      entry.generationId === candidates[index].generationId && typeof entry.defectsResolved === "boolean" &&
      storedVisualVerdict(entry.verdict, candidates[index].blueprint)?.assessment)) return false;
    const winner = selectVisualWinner(evaluated);
    const selected = candidates.find(({ generationId }) => generationId === winner?.generationId);
    if (!selected || !winner?.verdict.passed || winner.generationId !== review.reassessment.winner) return false;

    const visualReview: PreviewVisualReview = {
      ...restartVisualReview(owner, selected.attempt), reassessment: review.reassessment,
      ...(review.recovery && { recovery: true }),
    };
    const [restored] = await tx.update(jobs).set({ ...selected.generation, visualReview })
      .where(activeAuthoringLease(lease)).returning();
    if (!restored) return false;
    if (selected.generationId !== lease.generationId) {
      await deleteCombinationImages(tx, owner.puzzleDate);
      await tx.insert(images).values(selected.rows);
    }
    const promoted = await promoteApprovedVisualReview(tx, { ...restored, leaseToken: lease.leaseToken },
      selected.blueprint, selected.images, winner.verdict);
    if (!promoted) throw new Error("Lost visual review lease during restoration.");
    return true;
  });
}
