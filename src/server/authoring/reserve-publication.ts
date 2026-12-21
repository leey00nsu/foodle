import { and, eq, lt, sql } from "drizzle-orm";

import { AUTHORING_WORKER_POLL_INTERVAL_MS, KST_READINESS_CHECK_HOUR } from "@/entities/puzzle/model/authoring-schedule";
import type { FoodleDatabase } from "@/server/db/client";
import {
  dailyPuzzleAuthoring as jobs, dailyPuzzleCombinationImages as images, dailyPuzzleFallbacks as history,
  dailyPuzzles as puzzles, gameSessions, imageCache, puzzleReserves as slots,
  type DailyPuzzleAuthoring, type PuzzleReviewBackup,
} from "@/server/db/schema";
import { PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import { HOUR_MS, startOfKstDay, toKstDate } from "@/shared/lib/kst-date";

import { autoPublishPuzzleAuthoring, hasPublicationIngredientFiles, hasSealedBatch, retryPuzzleAuthoring } from "./authoring-service";
import { appendSelection, currentMenuPlan, lockMenuPlanningDate } from "./menu-planning";
import { lockMenuReservations } from "./menu-reservation";
import { getPuzzleReview } from "./puzzle-review-state";
import { defaultAuthoringDate } from "./recipe-contract";
import { emptyReserve, lockInventory, releasePuzzleReserve, retryableFailures, type Inventory } from "./reserve-inventory";
import { validateStock } from "./reserve-snapshot";

type Prepared = NonNullable<Awaited<ReturnType<typeof validateStock>>>;

class DateChanged extends Error {}

async function assign(
  tx: FoodleDatabase, date: string, now: Date, slot: number, prepared: Prepared,
  revision: number, clock: () => Date, original?: DailyPuzzleAuthoring,
) {
  const { job, puzzle, source, submissionDate, review, cache } = prepared;
  const selection = await appendSelection(tx, date, revision + 1, source, "automatic");
  const blueprint = { ...prepared.blueprint, puzzleDate: date };
  // The old job is locked and has no public puzzle. Deleting it cascades only to
  // its work rows. Every outstanding response still needs its old lease and generation.
  if (original) {
    await tx.delete(jobs).where(and(eq(jobs.puzzleDate, date), eq(jobs.generationId, original.generationId)));
    if (original.puzzleId) await tx.delete(puzzles).where(and(eq(puzzles.id, original.puzzleId), eq(puzzles.status, "draft")));
  }
  await tx.insert(puzzles).values({ ...puzzle, puzzleDate: date, blueprint, status: "draft" });
  await tx.insert(jobs).values({
    ...job, puzzleDate: date, blueprint, menuPlanRevision: selection.revision,
    visualReview: { ...review, preview: { ...review.preview, submissionDate } },
  });
  await tx.insert(images).values(prepared.images.map((row) => ({ ...row, puzzleDate: date })));
  await tx.insert(imageCache).values(cache);
  await tx.update(history).set({
    assignedAt: now, slot, puzzleId: puzzle.id, submissionDate,
    finalMenu: { menuName: source.menuName, menuNameEn: source.menuNameEn },
    originalRevision: revision, originalJob: original ? JSON.parse(JSON.stringify(original)) as PuzzleReviewBackup["job"] : null,
  }).where(eq(history.puzzleDate, date));
  // Re-read and verify the assigned blueprint, original receipts, icons, answer and all 220 cache entries.
  const publishAt = clock();
  if (toKstDate(publishAt) !== date) throw new DateChanged();
  const result = await autoPublishPuzzleAuthoring(tx, date, publishAt);
  if (result.status !== "published" || result.puzzleId !== puzzle.id) throw new Error("Reserve publication failed");
  // Replenishment starts on the next poll, never on the midnight publication path.
  await tx.update(slots).set({
    ...emptyReserve, retryAt: new Date(now.getTime() + AUTHORING_WORKER_POLL_INTERVAL_MS),
  }).where(eq(slots.slot, slot));
}

async function chooseReserve(tx: FoodleDatabase, date: string, inventory: Inventory, job?: DailyPuzzleAuthoring) {
  const available = inventory.filter((row) => row.state === "ready" && (!row.reservedFor || row.reservedFor === date));
  available.sort((a, b) => Number(!!b.reservedFor) - Number(!!a.reservedFor) || a.readyAt!.getTime() - b.readyAt!.getTime());
  for (const row of available) {
    const prepared = await validateStock(tx, date, inventory, row, job);
    if (prepared) return { row, prepared };
  }
}

// Shared by the worker and the first daily read. No provider work is permitted here.
export async function reconcilePuzzleReserve(
  database: FoodleDatabase, date: string, at: Date | (() => Date) = () => new Date(), caller: "worker" | "read" = "worker",
) {
  const clock = typeof at === "function" ? at : () => at;
  const now = clock();
  const today = toKstDate(now);
  if (date !== today && date !== defaultAuthoringDate(now)) return false;
  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, date);
    const [job] = await tx.select().from(jobs).where(eq(jobs.puzzleDate, date)).for("update");
    const [puzzle] = await tx.select().from(puzzles).where(eq(puzzles.puzzleDate, date)).for("update");
    if (toKstDate(clock()) !== today) return false;
    if (puzzle?.status === "published" || (await getPuzzleReview(tx, date))?.held) {
      await releasePuzzleReserve(tx, date);
      return puzzle?.status === "published";
    }
    // A miss on an unprovisioned installation is read-only. Check stock after the
    // date lock so a concurrent last-slot assignment cannot hide its published row.
    if (caller === "read" && !await tx.query.puzzleReserves.findFirst({
      // A health check must never initiate a takeover of a manual job.
      columns: { slot: true }, where: eq(slots.reservedFor, date),
    })) return false;
    if (puzzle) {
      if (job?.status !== "draft" || job.puzzleId !== puzzle.id || job.imageMode !== PRECOMPUTED_IMAGE_MODE ||
          await tx.query.gameSessions.findFirst({ where: eq(gameSessions.puzzleId, puzzle.id) })) return false;
      // Sealing and publication are separate worker steps. Only a reserved day can
      // finish automatic publication on a read, using the same checks as the worker.
      if (await hasSealedBatch(tx, job, puzzle) && await hasPublicationIngredientFiles(job, puzzle)) {
        if (date !== today || !await tx.query.puzzleReserves.findFirst({
          columns: { slot: true }, where: eq(slots.reservedFor, date),
        })) return false;
        const publishAt = clock();
        if (toKstDate(publishAt) !== date) return false;
        const published = await autoPublishPuzzleAuthoring(tx, date, publishAt);
        if (toKstDate(clock()) !== date) throw new DateChanged();
        return published.status === "published";
      }
    } else if (job?.puzzleId) {
      return false;
    }
    const plan = await currentMenuPlan(tx, date);
    const failure = job?.failure ?? (plan?.workerAttemptedAt && plan.failure);
    if (date > today && !failure && now.getTime() - startOfKstDay(now) < KST_READINESS_CHECK_HOUR * HOUR_MS) {
      await releasePuzzleReserve(tx, date);
      return false;
    }
    await lockMenuReservations(tx);
    await tx.update(slots).set({ reservedFor: null }).where(lt(slots.reservedFor, today));
    const inventory = await lockInventory(tx);
    if (date > today && inventory.some((row) => row.reservedFor === date)) return false;
    const name = plan?.selection ?? job;
    await tx.insert(history).values({
      puzzleDate: date, reason: failure ?? (puzzle ? "invalid_draft" : job?.status ?? "missing"), detectedAt: now,
      originalRevision: plan?.revision,
      originalMenu: name?.menuName && name.menuNameEn ? { menuName: name.menuName, menuNameEn: name.menuNameEn } : null,
    }).onConflictDoNothing();
    const selected = await chooseReserve(tx, date, inventory, job);
    if (!selected) {
      await tx.update(history).set({ shortageAt: now }).where(and(eq(history.puzzleDate, date), sql`${history.shortageAt} is null`));
      // Only the worker may resume a failed transport. The job update trigger
      // and provider's next-check time bound retries even after a restart.
      if (caller === "worker" && job?.imageMode === PRECOMPUTED_IMAGE_MODE &&
          job.failure && retryableFailures.has(job.failure) && await tx.query.dailyPuzzleAuthoring.findFirst({
            columns: { generationId: true },
            where: and(eq(jobs.puzzleDate, date),
              sql`greatest(${jobs.updatedAt} + interval '1 minute', ${jobs.nextCheckAt}) <= clock_timestamp()`),
          })) {
        await retryPuzzleAuthoring(tx, date, { now });
      }
      return false;
    }
    const { row, prepared } = selected;
    if (!row.reservedFor) {
      await tx.update(slots).set({ reservedFor: date }).where(eq(slots.slot, row.slot));
      await tx.update(history).set({ reservedAt: now, slot: row.slot }).where(eq(history.puzzleDate, date));
    }
    if (date > today) return false;
    await assign(tx, date, now, row.slot, prepared, plan?.revision ?? 0, clock, job);
    // Roll back the entire swap, including the stock debit, if the day ended during the writes.
    if (toKstDate(clock()) !== date) throw new DateChanged();
    return true;
  }).catch((error: unknown) => {
    if (error instanceof DateChanged) return false;
    throw error;
  });
}
