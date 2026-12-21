import { eq, sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { puzzleReserves as slots, type DailyPuzzleAuthoring } from "@/server/db/schema";

import { readMenuReservations } from "./menu-reservation";
import { normalizedMenuName, sourceNames } from "./recipe-source-names";

export type Reserve = typeof slots.$inferSelect;
export const retryableFailures = new Set(["leesfield_request", "leesfield_status", "leesfield_project", "openai_request", "deadline"]);
export const emptyReserve = {
  state: "empty", source: null, submissionDate: null, snapshot: null, reservedFor: null,
  readyAt: null, leaseToken: null, leaseUntil: null, retryAt: null, failures: 0, failure: null,
} as const;

export async function releasePuzzleReserve(tx: FoodleDatabase, date: string) {
  await tx.update(slots).set({ reservedFor: null }).where(eq(slots.reservedFor, date));
}

// Call under the shared menu lock. Never load all three image sets just to count or claim a slot.
export function lockInventory(tx: FoodleDatabase) {
  return tx.select({
    slot: slots.slot, state: slots.state, source: slots.source, submissionDate: slots.submissionDate,
    readyAt: slots.readyAt, reservedFor: slots.reservedFor, failures: slots.failures, retryAt: slots.retryAt,
    leased: sql<boolean>`${slots.leaseUntil} > clock_timestamp()`,
  }).from(slots).orderBy(slots.slot).for("update");
}
export type Inventory = Awaited<ReturnType<typeof lockInventory>>;

export async function reserveNames(
  tx: FoodleDatabase, date: string, inventory: Inventory, except?: number,
  rejectedDrafts: DailyPuzzleAuthoring["rejectedDrafts"] = [],
) {
  const real = await readMenuReservations(tx, { puzzleDate: date, rejectedDrafts }, true, true);
  const others = inventory.flatMap(({ source, slot }) => slot !== except && source ? sourceNames(source) : [])
    .filter((name) => typeof name === "string");
  const used = new Set(others.map(normalizedMenuName));
  return {
    names: [...real.names, ...others],
    conflicts: (source: NonNullable<Reserve["source"]>) =>
      real.isUsed(source) || sourceNames(source).some((name) => used.has(normalizedMenuName(name))),
  };
}
