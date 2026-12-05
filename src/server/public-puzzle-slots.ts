import type { DailyPuzzle, PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle/model/contracts";

export function ingredientLabels(publicData: PuzzlePublicData) {
  const optionsBySlot = new Map(publicData.slots.map(({ id, options }) => [
    id, new Map(options.map(({ id, label }) => [id, label])),
  ]));
  return new Map(publicData.ingredientPool?.map(({ id, slotId, optionId }) => {
    const label = optionsBySlot.get(slotId)?.get(optionId);
    if (label === undefined) throw new Error("Ingredient pool entry has no matching option.");
    return [id, label];
  }));
}

export function publicPuzzleOptions(publicData: PuzzlePublicData): Pick<DailyPuzzle, "slots" | "ingredients"> {
  const { slots, ingredientPool, ingredientIcons } = publicData;
  if (ingredientPool) {
    const ingredients = [...ingredientLabels(publicData)].map(([id, label]) => {
      if (!ingredientIcons) return { id, label };
      const iconUrl = ingredientIcons[id];
      if (!iconUrl) throw new Error("Pixel ingredient has no matching icon.");
      const labelLength = Array.from(label.normalize("NFC").replace(/\s/gu, "")).length;
      return { id, iconUrl, labelLength };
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

export function completedPuzzleRecipe(publicData: PuzzlePublicData, recipe: RecipeAnswer): RecipeAnswer {
  const answer = publicPuzzleRecipe(publicData, recipe);
  if (!publicData.ingredientIcons) return answer;

  const correctIds = new Set(answer.slots.map(({ optionId }) => optionId));
  return {
    ...answer,
    distractors: [...ingredientLabels(publicData)]
      .filter(([id]) => !correctIds.has(id))
      .map(([id, label]) => ({ id, label })),
  };
}
