import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";

import type { LlmMenuSource } from "./llm-menu-source";
import type { GroundedRecipeSource } from "./recipe-sources";
import {
  hasStaticRecipeIngredients, STATIC_INGREDIENT_CATALOG_V2_VERSION, staticIngredientForKey,
  type StaticIngredientCatalogVersion,
} from "./static-ingredient-catalog";
import { staticRecipeSources } from "./static-recipe-sources";

export type BlueprintRecipeSource = GroundedRecipeSource & {
  category: BlueprintCuisine;
  baseDetailsEn: readonly string[];
  recipeEvidence?: { title: string; base: string; ingredients: readonly string[] };
  ingredientEvidence: readonly { canonicalKey: string; dishDetailEn: string }[];
};

export type DailyBlueprintSource = BlueprintRecipeSource | LlmMenuSource;

const v2EvidenceKeys = new Map([
  ["pork_belly", "pork"],
  ["braised_pigs_trotters", "pork"],
  ["chashu_pork", "pork"],
  ["raw_egg_yolk", "egg"],
  ["fried_egg", "egg"],
  ["soft_boiled_egg", "egg"],
  ["cherry_tomato", "tomato"],
  ["sliced_tomato", "tomato"],
  ["squid_ring", "squid"],
  ["whole_squid", "squid"],
  ["boiled_dumpling", "dumpling"],
  ["fried_dumpling", "dumpling"],
]);

export function blueprintIngredientEvidenceForCatalog(source: BlueprintRecipeSource, version: StaticIngredientCatalogVersion) {
  if (version !== STATIC_INGREDIENT_CATALOG_V2_VERSION) {
    return source.ingredientEvidence.filter(({ canonicalKey }) => staticIngredientForKey(canonicalKey, version));
  }
  const evidenceByKey = new Map<string, BlueprintRecipeSource["ingredientEvidence"][number]>();
  for (const evidence of source.ingredientEvidence) {
    const canonicalKey = v2EvidenceKeys.get(evidence.canonicalKey) ?? evidence.canonicalKey;
    if (!evidenceByKey.has(canonicalKey) && staticIngredientForKey(canonicalKey, version)) {
      evidenceByKey.set(canonicalKey, { ...evidence, canonicalKey });
    }
  }
  return [...evidenceByKey.values()];
}

export function supportsBlueprintCatalog(source: DailyBlueprintSource, version: StaticIngredientCatalogVersion) {
  if (!("ingredientEvidence" in source)) return true;
  const evidence = blueprintIngredientEvidenceForCatalog(source, version);
  return new Set(evidence.map(({ canonicalKey }) => canonicalKey)).size >= INGREDIENT_SELECTION_COUNT;
}

type IngredientEvidence = readonly [canonicalKey: string, dishDetailEn: string];

function targetedSource(
  category: BlueprintCuisine, id: string, menuName: string, menuNameEn: string, sourceUrl: string,
  baseDetailsEn: readonly string[], ingredients: readonly IngredientEvidence[],
): BlueprintRecipeSource {
  return {
    id, menuName, menuNameEn, sourceUrl, category, baseDetailsEn, slots: [],
    ingredientEvidence: ingredients.map(([canonicalKey, dishDetailEn]) => ({ canonicalKey, dishDetailEn })),
  };
}

const koreanSources: BlueprintRecipeSource[] = staticRecipeSources.filter(hasStaticRecipeIngredients).map((source) => ({
  ...source,
  category: "korean",
  baseDetailsEn: source.fixedFoodTagsEn ?? [],
  ingredientEvidence: source.slots.map(({ answer }) => ({
    canonicalKey: answer.ingredientKey!,
    dishDetailEn: answer.foodTag,
  })),
}));

export const blueprintRecipeSources: readonly BlueprintRecipeSource[] = [
  ...koreanSources,
  targetedSource("chinese", "young-chow-fried-rice", "양저우 볶음밥", "Young Chow Fried Rice",
    "https://thewoksoflife.com/young-chow-fried-rice/",
    ["loose wok-fried grains of rice", "folded scrambled eggs, green peas and small cubes of Chinese roast pork"], [
      ["whole_shrimp", "small whole peeled shrimp, blanched and tossed through the rice"],
      ["green_onion", "finely sliced scallion rings tossed through at the end"],
      ["lettuce", "small shreds of lettuce, just wilted at the edges"],
    ]),
  targetedSource("western", "blt-pizza", "BLT 피자", "BLT Pizza",
    "https://www.kingarthurbaking.com/recipes/blt-pizza-recipe",
    ["round crisp pizza crust with a light mayonnaise drizzle"], [
      ["bacon", "crisp browned bacon pieces scattered over the top"],
      ["lettuce", "fresh shredded lettuce spread over the baked pizza"],
      ["sliced_tomato", "ripe red tomato slices baked on the crust"],
      ["mozzarella_cheese", "shredded mozzarella melted across the crust"],
      ["parmesan_cheese", "finely grated Parmesan baked onto the crust"],
    ]),
  targetedSource("japanese", "kitsune-udon", "키츠네 우동", "Kitsune Udon",
    "https://www.justonecookbook.com/kitsune-udon/",
    ["clear amber dashi seasoned with soy sauce and mirin"], [
      ["udon_noodles", "thick ivory udon strands looping through the broth"],
      ["fried_tofu_pouch", "flat golden-brown seasoned inari-age pouches on the surface"],
      ["fish_cake", "thin narutomaki slices with a pink spiral against a white edge"],
      ["green_onion", "thin green scallion rings floating on the broth"],
    ]),
  targetedSource("dessert", "strawberry-parfait", "딸기 파르페", "Strawberry Parfait",
    "https://www.justonecookbook.com/parfait/",
    ["vertical layers of pale sponge cake and crunchy cornflake cereal", "Pocky sticks and a mint sprig at the top"], [
      ["strawberry", "red strawberry halves arranged upright along the outer layers"],
      ["whipped_cream", "white whipped cream swirls filling the space between layers"],
      ["ice_cream_scoop", "a rounded vanilla ice cream scoop near the top"],
      ["almond", "thin toasted almond flakes scattered over the top"],
    ]),
];
