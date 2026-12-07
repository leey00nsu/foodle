import { createHash } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import { LEGACY_THREE_SLOT_COUNT } from "@/entities/puzzle/model/game-rules";
import type { CookSelection } from "@/entities/puzzle/model/contracts";
import {
  blueprintOptionKeys, DAILY_PUZZLE_BLUEPRINT_VERSION, resolvePuzzleIngredientCatalogVersion,
} from "@/server/authoring/daily-puzzle-blueprint";
import { hasStaticIngredientIconPaths, STATIC_INGREDIENT_CATALOG_VERSION } from "@/server/authoring/static-ingredient-catalog";
import type { FoodleDatabase } from "@/server/db/client";
import { imageCache, type DailyPuzzle } from "@/server/db/schema";
import { assembleBlueprintPrompt, blueprintImageComboKey } from "@/server/generation/blueprint-prompt";
import {
  buildCombinationPromptPlan,
  combinationPromptKey,
  COMBINATION_PROMPT_VERSION,
  storedCombinationPrompt,
} from "@/server/generation/combination-prompts";
import {
  composePuzzleFoodTagPrompt,
  FOOD_TAG_PROMPT_VERSION,
  INGREDIENT_POOL_FOOD_TAG_PROMPT_VERSION,
  SHARED_FOOD_TAG_PROMPT_VERSION,
  THREE_SLOT_FOOD_TAG_PROMPT_VERSION,
} from "@/server/generation/food-tag-prompt";
import { resolveIngredientSelections } from "@/server/ingredient-pool";

import { normalizeSelections } from "./cook-input";

export function imageComboKey(
  selections: readonly CookSelection[],
  basePromptEn?: string | null,
  fixedFoodTagsEn?: readonly string[] | null,
  isIngredientPool = false,
) {
  const orderedIds = normalizeSelections(selections).map(({ slotId, optionId }) => [slotId, optionId]);
  const legacyCombo = basePromptEn == null
    ? [FOOD_TAG_PROMPT_VERSION, orderedIds]
    : [SHARED_FOOD_TAG_PROMPT_VERSION, orderedIds, basePromptEn];
  const version = isIngredientPool ? INGREDIENT_POOL_FOOD_TAG_PROMPT_VERSION : THREE_SLOT_FOOD_TAG_PROMPT_VERSION;
  const combo = isIngredientPool || (selections.length === LEGACY_THREE_SLOT_COUNT && fixedFoodTagsEn != null)
    ? [version, orderedIds, basePromptEn, fixedFoodTagsEn]
    : legacyCombo;
  return createHash("sha256").update(JSON.stringify(combo)).digest("hex");
}

export function resolvePuzzleImageCatalogVersion(puzzle: DailyPuzzle) {
  const { blueprintVersion, blueprint, ingredientCatalogVersion } = puzzle;
  if (blueprintVersion !== null || blueprint !== null) {
    if (blueprintVersion !== DAILY_PUZZLE_BLUEPRINT_VERSION || blueprint?.puzzleDate !== puzzle.puzzleDate) return undefined;
    return resolvePuzzleIngredientCatalogVersion(puzzle);
  }
  // Procedural and combination-map puzzles predate the version column.
  return ingredientCatalogVersion === null ? STATIC_INGREDIENT_CATALOG_VERSION : undefined;
}

export function resolvePuzzleImagePrompt(puzzle: DailyPuzzle, selections: CookSelection[]) {
  const version = resolvePuzzleImageCatalogVersion(puzzle);
  if (!version) return undefined;

  const { blueprint, combinationPromptVersion, combinationPrompts, publicData, basePromptEn, fixedFoodTagsEn } = puzzle;
  if (blueprint) {
    if (combinationPromptVersion !== null || combinationPrompts !== null ||
        !publicData.ingredientPool || !puzzle.generationModelId?.trim() || !puzzle.generationOutput) return undefined;

    const ingredients = resolveIngredientSelections(publicData.ingredientPool, selections);
    const optionKeys = blueprintOptionKeys(blueprint, publicData, version);
    const slotId = publicData.slots[0]?.id;
    if (!ingredients || !optionKeys || ingredients.some((entry) => entry.slotId !== slotId)) return undefined;
    const keys = ingredients.map(({ optionId }) => optionKeys.get(optionId)).filter((key) => key !== undefined);
    const assembled = assembleBlueprintPrompt(blueprint, keys);
    if (!assembled) return undefined;
    const comboKey = blueprintImageComboKey(assembled.key);
    return { prompt: assembled.prompt, comboKey };
  }
  if (combinationPromptVersion === null && combinationPrompts === null) {
    const prompt = composePuzzleFoodTagPrompt(publicData, selections, puzzle.optionPrompts, basePromptEn, fixedFoodTagsEn);
    return prompt ? {
      prompt, comboKey: imageComboKey(selections, basePromptEn, fixedFoodTagsEn, publicData.ingredientPool !== undefined),
    } : undefined;
  }
  if (combinationPromptVersion !== COMBINATION_PROMPT_VERSION ||
      !puzzle.generationModelId?.trim() || !puzzle.generationOutput) return undefined;

  const key = combinationPromptKey(selections.map(({ optionId }) => optionId));
  const plan = buildCombinationPromptPlan(puzzle, hasStaticIngredientIconPaths(publicData, version));
  if (!key || !plan) return undefined;
  const prompt = storedCombinationPrompt(plan, combinationPrompts, key);
  if (!prompt || (key === plan.answerKey && prompt !== puzzle.generationPrompt)) return undefined;

  const comboKey = createHash("sha256").update(JSON.stringify([combinationPromptVersion, key])).digest("hex");
  return { prompt, comboKey };
}

export async function countImageUse(tx: FoodleDatabase, cacheId: string) {
  await tx.update(imageCache)
    .set({ useCount: sql`${imageCache.useCount} + 1` })
    .where(eq(imageCache.id, cacheId));
}
