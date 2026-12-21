import { randomUUID } from "node:crypto";

import { and, eq, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Pool } from "pg";

import type { FoodleDatabase } from "@/server/db/client";
import * as schema from "@/server/db/schema";
import {
  dailyMenuPlanRevisions, dailyPuzzleAuthoring as jobs, dailyPuzzles, imageCache, puzzleReserves as slots,
  type PuzzleReviewBackup,
} from "@/server/db/schema";
import { blueprintCuisineCategories } from "@/shared/lib/blueprint-cuisine";
import { toKstDate } from "@/shared/lib/kst-date";

import { dbAfter } from "./authoring-lease";
import { advancePuzzleAuthoring, newDeadline, newGenerationSettings } from "./authoring-service";
import { loadCombinationImages } from "./daily-combination-images";
import { lockMenuReservations } from "./menu-reservation";
import { getAuthoringOpenAIModel, OpenAIRecipeClient, OpenAIRecipeError } from "./openai-recipe";
import { emptyReserve, lockInventory, reserveNames, retryableFailures, type Reserve } from "./reserve-inventory";
import { readReserveSnapshot, validateStock } from "./reserve-snapshot";
import { getActiveIngredientCatalogVersion } from "./static-ingredient-catalog";

const reserveLeaseMs = 120_000;
const clearLease = { leaseToken: null, leaseUntil: null };
type Claim = Pick<Reserve, "slot" | "failures" | "source"> & { date: string; token: string; excludedNames: string[] };

async function acquire(database: FoodleDatabase, now: Date, audit: boolean): Promise<Claim | undefined> {
  return database.transaction(async (tx) => {
    await lockMenuReservations(tx);
    const today = toKstDate(now);
    await tx.update(slots).set({ reservedFor: null }).where(lt(slots.reservedFor, today));
    const inventory = await lockInventory(tx);
    if (audit) {
      for (const row of inventory) {
        if (row.state === "ready") await validateStock(tx, row.reservedFor ?? today, inventory, row);
      }
    }
    const slot = inventory.find((row) => row.state === "preparing") ?? inventory.find((row) => row.state === "empty");
    if (!slot || slot.leased || (slot.retryAt && slot.retryAt > now)) return;
    const date = slot.submissionDate ?? today;
    const token = randomUUID();
    const excludedNames = slot.source ? [] : (await reserveNames(tx, today, inventory)).names;
    await tx.update(slots).set({
      state: "preparing", submissionDate: date, leaseToken: token, leaseUntil: dbAfter(reserveLeaseMs), retryAt: null,
    }).where(eq(slots.slot, slot.slot));
    return { slot: slot.slot, failures: slot.failures, source: slot.source, token, date, excludedNames };
  });
}

function owns(claim: Claim) {
  return and(eq(slots.slot, claim.slot), eq(slots.leaseToken, claim.token), sql`${slots.leaseUntil} > clock_timestamp()`);
}

async function clearStage(tx: FoodleDatabase) {
  // The active slot is unique. Foreign keys remove its images and cache as well.
  await tx.execute(sql`delete from foodle_reserve.daily_puzzle_authoring`);
  await tx.execute(sql`delete from foodle_reserve.daily_puzzles`);
  await tx.execute(sql`delete from foodle_reserve.daily_menu_plan_revisions`);
}

async function failed(tx: FoodleDatabase, claim: Claim, now: Date, failure: string, discard: boolean) {
  const failures = claim.failures + 1;
  const retryAt = new Date(now.getTime() + Math.min(60, 2 ** (failures - 1)) * 60_000);
  const [owner] = await tx.update(slots).set({
    ...(discard ? emptyReserve : clearLease), failures, retryAt, failure,
  }).where(owns(claim)).returning({ slot: slots.slot });
  if (owner && discard) await clearStage(tx);
}

async function prepareMenu(database: FoodleDatabase, claim: Claim, now: Date, openai: OpenAIRecipeClient) {
  const { date, excludedNames } = claim;
  const version = getActiveIngredientCatalogVersion();
  const category = blueprintCuisineCategories[(claim.slot - 1 + claim.failures) % blueprintCuisineCategories.length];
  const proposals = await openai.proposeDailyMenus(getAuthoringOpenAIModel(), [{ date, category, excludedNames }],
    AbortSignal.timeout(25_000), version);
  const source = proposals.get(date);
  await database.transaction(async (tx) => {
    await lockMenuReservations(tx);
    const inventory = await lockInventory(tx);
    if (!source || (await reserveNames(tx, toKstDate(now), inventory)).conflicts(source)) {
      return failed(tx, claim, now, source ? "duplicate_menu" : "menu_unavailable", true);
    }
    const [owner] = await tx.update(slots).set({ ...clearLease, source }).where(owns(claim)).returning({ slot: slots.slot });
    if (!owner) return;
    await tx.execute(sql`set local search_path to foodle_reserve`);
    await tx.insert(dailyMenuPlanRevisions).values({
      puzzleDate: date, revision: 1, menuId: source.id, menuName: source.menuName,
      menuNameEn: source.menuNameEn, source, selectedBy: "automatic",
    });
    await tx.insert(jobs).values({ puzzleDate: date, menuPlanRevision: 1, ...newGenerationSettings(version) });
  });
}

// Pin one connection, with no public fallback and no transaction spanning a provider call.
// Never return a connection with a private search path to the shared worker pool.
async function progressStage(pool: Pool, claim: Claim, openai: OpenAIRecipeClient) {
  const client = await pool.connect();
  let reset = false;
  try {
    await client.query("set search_path to foodle_reserve");
    const stage = drizzle(client, { schema });
    const result = await advancePuzzleAuthoring(stage, claim.date, undefined, openai, false, claim.token);
    if (result.status !== "draft") return result;
    const [job] = await stage.select().from(jobs).where(eq(jobs.puzzleDate, claim.date));
    const [puzzle] = await stage.select().from(dailyPuzzles).where(eq(dailyPuzzles.id, result.puzzleId));
    const images = await loadCombinationImages(stage, claim.date);
    const cache = await stage.select().from(imageCache).where(eq(imageCache.puzzleId, result.puzzleId));
    const snapshot: PuzzleReviewBackup = JSON.parse(JSON.stringify({ job, puzzle, images, cache }));
    return { ...result, snapshot };
  } finally {
    try {
      await client.query("reset search_path");
      reset = true;
    } finally {
      client.release(!reset);
    }
  }
}

export async function replenishPuzzleReserves(
  database: FoodleDatabase & { $client: Pool }, now: Date, openai = new OpenAIRecipeClient(), audit = false,
) {
  const claim = await acquire(database, now, audit);
  if (!claim) return;
  try {
    if (!claim.source) return await prepareMenu(database, claim, now, openai);
    const result = await progressStage(database.$client, claim, openai);
    if (result.status === "pending") {
      await database.update(slots).set(clearLease).where(owns(claim));
      return;
    }
    if (result.status === "failed") {
      const reason = result.reason;
      return await database.transaction(async (tx) => {
        // Ambiguous transport failures must keep their exact body, key and provider ID.
        if (retryableFailures.has(reason)) {
          const [owner] = await tx.select({ slot: slots.slot }).from(slots).where(owns(claim)).for("update");
          if (!owner) return;
          await failed(tx, claim, now, reason, false);
          await tx.execute(sql`set local search_path to foodle_reserve`);
          await tx.update(jobs).set({ status: "pending", failure: null, deadlineAt: newDeadline(getActiveIngredientCatalogVersion()) })
            .where(eq(jobs.puzzleDate, claim.date));
        } else {
          await failed(tx, claim, now, reason, true);
        }
      });
    }
    const snapshot = "snapshot" in result ? result.snapshot : null;
    const prepared = await readReserveSnapshot({ snapshot, submissionDate: claim.date, source: claim.source });
    return await database.transaction(async (tx) => {
      await lockMenuReservations(tx);
      const inventory = await lockInventory(tx);
      if (!prepared) return failed(tx, claim, now, "invalid_snapshot", true);
      if ((await reserveNames(tx, toKstDate(now), inventory, claim.slot)).conflicts(prepared.source)) {
        return failed(tx, claim, now, "duplicate_menu", true);
      }
      const [owner] = await tx.update(slots).set({
        ...clearLease, state: "ready", readyAt: now, snapshot, failure: null, failures: 0,
      }).where(owns(claim)).returning({ slot: slots.slot });
      if (owner) await clearStage(tx);
      return !!owner;
    });
  } catch (error) {
    const reason = error instanceof OpenAIRecipeError ? error.reason : "unexpected_error";
    await database.transaction((tx) => failed(tx, claim, now, reason, false));
    if (!(error instanceof OpenAIRecipeError)) throw error;
  }
}
