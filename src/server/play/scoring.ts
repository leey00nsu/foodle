import type {
  CookSelection,
  RecipeAnswer,
  SlotResult,
} from "@/entities/puzzle";

export function scoreSelections(
  selections: CookSelection[],
  recipe: RecipeAnswer,
): SlotResult[] {
  const answers = new Map(recipe.slots.map((slot) => [slot.slotId, slot.optionId]));

  return selections.map((selection) => ({
    ...selection,
    correct: answers.get(selection.slotId) === selection.optionId,
  }));
}

export function starsForSuccess(attemptNumber: number): number {
  return 4 - attemptNumber;
}
