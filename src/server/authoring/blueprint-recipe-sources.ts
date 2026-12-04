import type { BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";

import type { LlmMenuSource } from "./llm-menu-source";
import type { GroundedRecipeSource } from "./recipe-sources";
import { hasStaticRecipeIngredients } from "./static-ingredient-catalog";
import { staticRecipeSources } from "./static-recipe-sources";

export { blueprintCuisineCategories, type BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";

export type BlueprintRecipeSource = GroundedRecipeSource & {
  category: BlueprintCuisine;
  baseDetailsEn: readonly string[];
  recipeEvidence?: { title: string; base: string; ingredients: readonly string[] };
  ingredientEvidence: readonly { canonicalKey: string; dishDetailEn: string }[];
};

export type DailyBlueprintSource = BlueprintRecipeSource | LlmMenuSource;

type IngredientEvidence = readonly [canonicalKey: string, dishDetailEn: string];

function targetedSource(
  category: BlueprintCuisine, id: string, menuName: string, aliases: readonly string[], sourceUrl: string,
  baseDetailsEn: readonly string[], ingredients: readonly IngredientEvidence[],
): BlueprintRecipeSource {
  return {
    id, menuName, aliases, sourceUrl, category, baseDetailsEn, slots: [],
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
  targetedSource("chinese", "young-chow-fried-rice", "양저우 볶음밥",
    ["양저우식 볶음밥", "양주 볶음밥", "Young Chow fried rice", "Yangzhou fried rice", "Yung Chow fried rice",
      "Yeung Chow fried rice"],
    "https://thewoksoflife.com/young-chow-fried-rice/",
    ["loose wok-fried grains of rice", "folded scrambled eggs, green peas and small cubes of Chinese roast pork"], [
      ["whole_shrimp", "small whole peeled shrimp, blanched and tossed through the rice"],
      ["green_onion", "finely sliced scallion rings tossed through at the end"],
      ["lettuce", "small shreds of lettuce, just wilted at the edges"],
    ]),
  targetedSource("western", "blt-pizza", "BLT 피자", ["베이컨 양상추 토마토 피자", "bacon lettuce tomato pizza"],
    "https://www.kingarthurbaking.com/recipes/blt-pizza-recipe",
    ["round crisp pizza crust with a light mayonnaise drizzle"], [
      ["bacon", "crisp browned bacon pieces scattered over the top"],
      ["lettuce", "fresh shredded lettuce spread over the baked pizza"],
      ["sliced_tomato", "ripe red tomato slices baked on the crust"],
      ["mozzarella_cheese", "shredded mozzarella melted across the crust"],
      ["parmesan_cheese", "finely grated Parmesan baked onto the crust"],
    ]),
  targetedSource("japanese", "kitsune-udon", "키츠네 우동",
    ["기츠네 우동", "유부 우동", "Kitsune udon", "きつねうどん"],
    "https://www.justonecookbook.com/kitsune-udon/",
    ["clear amber dashi seasoned with soy sauce and mirin"], [
      ["udon_noodles", "thick ivory udon strands looping through the broth"],
      ["fried_tofu_pouch", "flat golden-brown seasoned inari-age pouches on the surface"],
      ["fish_cake", "thin narutomaki slices with a pink spiral against a white edge"],
      ["green_onion", "thin green scallion rings floating on the broth"],
    ]),
  targetedSource("dessert", "strawberry-parfait", "딸기 파르페",
    ["딸기 과일 파르페", "일본식 딸기 파르페", "Strawberry parfait", "Fruit parfait"],
    "https://www.justonecookbook.com/parfait/",
    ["vertical layers of pale sponge cake and crunchy cornflake cereal", "Pocky sticks and a mint sprig at the top"], [
      ["strawberry", "red strawberry halves arranged upright along the outer layers"],
      ["whipped_cream", "white whipped cream swirls filling the space between layers"],
      ["ice_cream_scoop", "a rounded vanilla ice cream scoop near the top"],
      ["almond", "thin toasted almond flakes scattered over the top"],
    ]),
];
