import type { PuzzlePublicData, PuzzleSlot } from "@/entities/puzzle";

export function publicPuzzleSlots(publicData: PuzzlePublicData): PuzzleSlot[] {
  return publicData.slots.map(({ id, label, options }) => ({
    id,
    label,
    options: options.map(({ id, label }) => ({ id, label })),
  }));
}
