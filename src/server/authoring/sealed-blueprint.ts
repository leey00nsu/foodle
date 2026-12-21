import { isDeepStrictEqual } from "node:util";

import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import type { DailyPuzzleAuthoring } from "@/server/db/schema";

import { buildBlueprintRecipe, DAILY_PUZZLE_BLUEPRINT_VERSION, validateSavedDailyPuzzleBlueprint } from "./daily-puzzle-blueprint";
import { isBlueprintMenu } from "./menu-planning";
import { isStaticIngredientCatalogVersion } from "./static-ingredient-catalog";
import { PLACEMENT_REVIEW_PROFILE } from "./visual-review-state";

export function sealedBlueprint(job: DailyPuzzleAuthoring): DailyPuzzleBlueprint | undefined {
  const version = job.ingredientCatalogVersion;
  if (job.blueprintVersion !== DAILY_PUZZLE_BLUEPRINT_VERSION ||
      !isStaticIngredientCatalogVersion(version) ||
      job.combinationPromptVersion !== null || job.combinationPrompts !== null ||
      (job.visualReview?.profile !== undefined && job.visualReview.profile !== PLACEMENT_REVIEW_PROFILE) ||
      !job.recipe?.publicData.ingredientPool || !isBlueprintMenu(job.recipeSource)) {
    return undefined;
  }
  const blueprint = validateSavedDailyPuzzleBlueprint(
    job.blueprint, job.puzzleDate, job.recipeSource, job.recipe.answerRecipe.title, version, {
      visualQuality: job.visualReview !== null, placementLayout: job.visualReview?.profile === PLACEMENT_REVIEW_PROFILE,
    },
  );
  if (!blueprint) return undefined;
  const recipe = buildBlueprintRecipe(blueprint, job.recipe.publicData, version);
  if (!recipe || !isDeepStrictEqual(recipe.publicData, job.recipe.publicData) ||
      !isDeepStrictEqual(recipe.answerRecipe, job.recipe.answerRecipe) ||
      !isDeepStrictEqual(recipe.ingredientKeys, job.recipe.ingredientKeys)) {
    return undefined;
  }
  return blueprint;
}
