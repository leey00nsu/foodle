import { isDeepStrictEqual } from "node:util";

import { eq } from "drizzle-orm";
import { z } from "zod";

import type { FoodleDatabase } from "@/server/db/client";
import { puzzleReserves as slots, type DailyPuzzleAuthoring } from "@/server/db/schema";
import { DAILY_IMAGE_OUTPUT, PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";

import { hasPublicationIngredientFiles, sealedDraftBatch } from "./authoring-service";
import { matchesCombinationCache } from "./daily-combination-images";
import { llmMenuSourceSchema } from "./llm-menu-source";
import { restoreSnapshotDates } from "./puzzle-snapshot";
import { emptyReserve, reserveNames, type Inventory, type Reserve } from "./reserve-inventory";
import { PLACEMENT_REVIEW_PROFILE } from "./visual-review-state";

const uuid = z.guid();
const validId = (id: unknown) => uuid.safeParse(id).success;

// Validate before changing any date. A broken snapshot is a stock failure, not a reason
// to weaken the publication checks or discard the rest of the inventory.
export async function readReserveSnapshot(
  { snapshot, source, submissionDate }: Pick<Reserve, "snapshot" | "source" | "submissionDate">,
) {
  if (!snapshot || !source || !submissionDate) return;
  try {
    const restored = restoreSnapshotDates(snapshot);
    const { job, puzzle, images, cache } = restored;
    if (!validId(puzzle.id) || !validId(job.generationId) || !validId(job.imageBatchProviderId) ||
        images.some((row) => !validId(row.generationId) ||
          (row.replacementBatchId !== null && !validId(row.replacementBatchId))) ||
        cache.some((entry) => !validId(entry.id) || !validId(entry.generationId) || entry.leaseToken !== null ||
          entry.leaseUntil !== null)) return;
    if (!llmMenuSourceSchema.safeParse(source).success || !isDeepStrictEqual(job.recipeSource, source) ||
        job.menuName !== source.menuName || job.menuNameEn !== source.menuNameEn ||
        puzzle.menuName !== source.menuName || puzzle.menuNameEn !== source.menuNameEn ||
        puzzle.internalMenuName !== source.menuName || job.blueprint?.dishNameKo !== source.menuName ||
        job.status !== "draft" || puzzle.status !== "draft" || job.puzzleId !== puzzle.id ||
        job.failure || job.leaseToken || job.leaseUntil || job.reviewEvidence || job.reviewedAt ||
        job.adminPublishedAt || job.autoPublishedAt ||
        job.imageMode !== PRECOMPUTED_IMAGE_MODE || puzzle.imageMode !== job.imageMode ||
        !isDeepStrictEqual(job.generationOutput, DAILY_IMAGE_OUTPUT) ||
        job.visualReview?.profile !== PLACEMENT_REVIEW_PROFILE || job.visualReview.stage !== "remainder" ||
        job.visualReview.preview.submissionDate !== undefined || !job.visualReview.verdict.assessment ||
        job.puzzleDate !== submissionDate || puzzle.puzzleDate !== submissionDate ||
        images.some((image) => image.puzzleDate !== submissionDate || image.confirmedMissing) ||
        cache.some((entry) => entry.puzzleId !== puzzle.id || entry.useCount !== 0) ||
        new Set(cache.map(({ id }) => id)).size !== cache.length) return;
    if ([job, puzzle, ...images, ...cache].some((row) =>
      Object.values(row).some((value) => value instanceof Date && !Number.isFinite(value.getTime())))) return;
    const batch = sealedDraftBatch(job, puzzle, images);
    if (!batch || !matchesCombinationCache(cache, batch.assets) || !await hasPublicationIngredientFiles(job, puzzle)) return;
    return { ...restored, source, submissionDate, blueprint: job.blueprint, review: job.visualReview };
  } catch {
    return;
  }
}

// The menu lock and all slot locks are held by the caller. The background sweep
// and assignment must agree on which sets can still be used.
export async function validateStock(
  tx: FoodleDatabase, date: string, inventory: Inventory, row: Inventory[number], job?: DailyPuzzleAuthoring,
) {
  const [reserve] = await tx.select().from(slots).where(eq(slots.slot, row.slot));
  const prepared = await readReserveSnapshot(reserve);
  if (prepared && !(await reserveNames(tx, date, inventory, row.slot, job?.rejectedDrafts)).conflicts(prepared.source)) {
    return prepared;
  }
  await tx.update(slots).set({
    ...emptyReserve, failure: prepared ? "duplicate_menu" : "invalid_snapshot", failures: row.failures + 1,
  }).where(eq(slots.slot, row.slot));
  row.source = null;
  row.state = "empty";
  row.failures++;
}
