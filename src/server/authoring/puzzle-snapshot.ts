import type { PuzzleReviewBackup } from "@/server/db/schema";

export function restoreSnapshotDates(backup: PuzzleReviewBackup) {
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
