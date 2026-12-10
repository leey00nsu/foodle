import type { StaticIngredientCatalogVersion } from "./ingredient-catalog";

export type DailyPuzzleBlueprint = {
  ingredientCatalogVersion?: StaticIngredientCatalogVersion;
  puzzleDate: string;
  sourceId: string;
  dishNameKo: string;
  basePromptEn: string;
  baseIngredientKeys: string[];
  scenePromptEn: string;
  placementPositionsEn?: [string, string, string];
  correctKeys: string[];
  ingredients: { canonicalKey: string; dishPromptEn: string }[];
};

export const BLUEPRINT_BASE_PROMPT_MAX_LENGTH = 600;
export const BLUEPRINT_SCENE_PROMPT_MAX_LENGTH = 400;
export const BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH = 300;
export const BLUEPRINT_POSITION_MAX_LENGTH = 120;
export const MAX_REGENERATION_SEED = 2_147_483_647;
