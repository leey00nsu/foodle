import { INGREDIENT_CANDIDATE_COUNT, INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import {
  STATIC_INGREDIENT_CATALOG_VERSION, STATIC_INGREDIENT_CATALOG_V2_VERSION,
  type CatalogIngredient, type StaticIngredientCatalogVersion,
} from "@/entities/puzzle/model/ingredient-catalog";
import type { PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle/model/contracts";

import { isStaticIngredientFoodTag, type AuthoredRecipe } from "./recipe-contract";
import type { GroundedRecipeSource } from "./recipe-sources";
import manifestV2 from "./static-ingredient-manifest-v2.json";
import manifestV1 from "./static-ingredient-manifest.json";

export { STATIC_INGREDIENT_CATALOG_VERSION, STATIC_INGREDIENT_CATALOG_V2_VERSION, type StaticIngredientCatalogVersion };
export const staticIngredientCatalog: readonly CatalogIngredient[] = manifestV1;

function indexCatalog(ingredients: readonly CatalogIngredient[]) {
  return {
    ingredients,
    ingredientsByKey: new Map(ingredients.map((ingredient) => [ingredient.key, ingredient])),
    iconUrls: new Set(ingredients.map(({ iconUrl }) => iconUrl)),
  };
}

const catalogs = {
  [STATIC_INGREDIENT_CATALOG_VERSION]: indexCatalog(staticIngredientCatalog),
  [STATIC_INGREDIENT_CATALOG_V2_VERSION]: indexCatalog(manifestV2),
} satisfies Record<StaticIngredientCatalogVersion, ReturnType<typeof indexCatalog>>;

export function isStaticIngredientCatalogVersion(version: unknown): version is StaticIngredientCatalogVersion {
  return typeof version === "string" && Object.hasOwn(catalogs, version);
}

function catalogForVersion(version: string) {
  if (!isStaticIngredientCatalogVersion(version)) {
    throw new Error(`Unsupported ingredient catalog version: ${JSON.stringify(version)}`);
  }
  return catalogs[version];
}

export function getActiveIngredientCatalogVersion(): StaticIngredientCatalogVersion {
  const version = process.env.FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION ?? STATIC_INGREDIENT_CATALOG_VERSION;
  if (!isStaticIngredientCatalogVersion(version)) {
    throw new Error(`Invalid FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION: ${JSON.stringify(version)}`);
  }
  return version;
}

export function staticIngredientCatalogForVersion(version: string) {
  return catalogForVersion(version).ingredients;
}

export function staticIngredientForKey(key: string, version: string = STATIC_INGREDIENT_CATALOG_VERSION) {
  const { ingredientsByKey } = catalogForVersion(version);
  return ingredientsByKey.get(key);
}

export function hasStaticIngredientIconPaths(
  { ingredientIcons, ingredientPool }: PuzzlePublicData,
  version: string = STATIC_INGREDIENT_CATALOG_VERSION,
): boolean {
  const { iconUrls } = catalogForVersion(version);
  if (!ingredientIcons || !Array.isArray(ingredientPool) || ingredientPool.length !== INGREDIENT_CANDIDATE_COUNT ||
      Object.keys(ingredientIcons).length !== INGREDIENT_CANDIDATE_COUNT) return false;
  const paths = ingredientPool.map(({ id }) => ingredientIcons[id]);
  return new Set(paths).size === INGREDIENT_CANDIDATE_COUNT && paths.every((path) => iconUrls.has(path));
}

export function hasStaticRecipeIngredients(source: GroundedRecipeSource) {
  const { ingredientsByKey } = catalogs[STATIC_INGREDIENT_CATALOG_VERSION];
  const keys = new Set(source.slots.map(({ answer }) => answer.ingredientKey));
  return source.mode === "ingredient-pool" && source.slots.length === INGREDIENT_SELECTION_COUNT &&
    keys.size === INGREDIENT_SELECTION_COUNT &&
    [...keys].every((key) => key !== undefined && ingredientsByKey.has(key)) &&
    source.slots.every(({ answer }) => isStaticIngredientFoodTag(answer.foodTag));
}

export function matchesStaticRecipeAnswers(
  source: GroundedRecipeSource, recipe: AuthoredRecipe, answerRecipe: RecipeAnswer,
) {
  const { ingredientPool } = recipe.publicData;
  return recipe.answerRecipe.title === answerRecipe.title && source.slots.length === answerRecipe.slots.length &&
    source.slots.every(({ label, answer }, index) => {
      const choice = answerRecipe.slots[index];
      const sealed = recipe.answerRecipe.slots[index];
      const entry = ingredientPool?.find(({ slotId, optionId }) =>
        slotId === choice.slotId && optionId === choice.optionId);
      return entry && choice.slotId === sealed?.slotId && choice.optionId === sealed.optionId &&
        choice.slotLabel === label && choice.optionLabel === answer.label &&
        recipe.ingredientKeys?.[entry.id] === answer.ingredientKey &&
        recipe.optionPrompts[choice.slotId]?.[choice.optionId] === answer.foodTag;
    });
}

export function staticIngredientIcons(
  recipe: AuthoredRecipe, data: PuzzlePublicData = recipe.publicData, version: string = STATIC_INGREDIENT_CATALOG_VERSION,
) {
  const { ingredientsByKey } = catalogForVersion(version);
  const { ingredientPool: pool, slots } = data;
  const referencePool = recipe.publicData.ingredientPool;
  const keys = recipe.ingredientKeys;
  if (!Array.isArray(pool) || pool.length !== INGREDIENT_CANDIDATE_COUNT || referencePool?.length !== pool.length ||
      !keys || Object.keys(keys).length !== pool.length || new Set(Object.values(keys)).size !== pool.length) {
    return undefined;
  }

  const icons: Record<string, string> = {};
  for (const [index, { id, slotId, optionId }] of pool.entries()) {
    const reference = referencePool[index];
    const ingredient = Object.hasOwn(keys, id) ? ingredientsByKey.get(keys[id]) : undefined;
    const label = slots.find((slot) => slot.id === slotId)?.options.find((option) => option.id === optionId)?.label;
    if (reference?.id !== id || reference.slotId !== slotId || reference.optionId !== optionId ||
        !ingredient || ingredient.label !== label || Object.hasOwn(icons, id)) return undefined;
    icons[id] = ingredient.iconUrl;
  }
  return icons;
}

export function matchesStaticIngredientIcons(
  recipe: AuthoredRecipe, data: PuzzlePublicData, version: string = STATIC_INGREDIENT_CATALOG_VERSION,
) {
  const expected = staticIngredientIcons(recipe, data, version);
  const actual = data.ingredientIcons;
  return !!expected && !!actual && Object.keys(actual).length === INGREDIENT_CANDIDATE_COUNT &&
    Object.entries(expected).every(([id, url]) => Object.hasOwn(actual, id) && actual[id] === url);
}
