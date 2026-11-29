import type { DailyPuzzle, PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle";

export function publicPuzzleOptions(publicData: PuzzlePublicData): Pick<DailyPuzzle, "slots" | "ingredients"> {
  const { slots, ingredientPool } = publicData;
  if (ingredientPool) {
    const optionsBySlot = new Map(slots.map(({ id, options }) => [
      id, new Map(options.map(({ id, label }) => [id, label])),
    ]));
    const ingredients = ingredientPool.map(({ id, slotId, optionId }) => {
      const label = optionsBySlot.get(slotId)?.get(optionId);
      if (label === undefined) throw new Error("Ingredient pool entry has no matching option.");
      return { id, label };
    });
    return { slots: [], ingredients };
  }
  return {
    slots: slots.map(({ id, label, options }) => ({
      id,
      label,
      options: options.map(({ id, label }) => ({ id, label })),
    })),
  };
}

export function publicPuzzleRecipe(publicData: PuzzlePublicData, recipe: RecipeAnswer): RecipeAnswer {
  const pool = publicData.ingredientPool;
  if (!pool) return recipe;

  return {
    title: recipe.title,
    slots: recipe.slots.map(({ slotId, optionId, optionLabel }) => {
      const ingredient = pool.find((entry) => entry.slotId === slotId && entry.optionId === optionId);
      if (!ingredient) throw new Error("Puzzle answer is missing from the ingredient pool.");
      return { slotId: ingredient.id, optionId: ingredient.id, slotLabel: "재료", optionLabel };
    }),
  };
}
