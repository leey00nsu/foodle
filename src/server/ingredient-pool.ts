import { randomInt, randomUUID } from "node:crypto";

import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { CookSelection, IngredientPoolEntry, PuzzlePublicData } from "@/entities/puzzle/model/contracts";

export function buildIngredientPool(publicData: PuzzlePublicData): IngredientPoolEntry[] {
  const pool = publicData.slots.flatMap((slot) => slot.options.map((option) => ({
    id: randomUUID(),
    slotId: slot.id,
    optionId: option.id,
  })));
  for (let index = pool.length - 1; index > 0; index--) {
    const other = randomInt(index + 1);
    [pool[index], pool[other]] = [pool[other], pool[index]];
  }
  return pool;
}

export function resolveIngredientSelections(
  pool: readonly IngredientPoolEntry[],
  selections: readonly CookSelection[],
): IngredientPoolEntry[] | undefined {
  if (selections.length !== INGREDIENT_SELECTION_COUNT || selections.some(({ slotId, optionId }) => slotId !== optionId)) {
    return undefined;
  }
  const ids = new Set(selections.map(({ optionId }) => optionId));
  if (ids.size !== selections.length) return undefined;
  const ingredients = pool.filter(({ id }) => ids.has(id));
  return ingredients.length === ids.size ? ingredients : undefined;
}
