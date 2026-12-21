import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import type { GroundedRecipeSource } from "@/server/authoring/recipe-sources";
import { baseImagePrompt } from "@/server/generation/food-tag-prompt";

import { fixtureOptionPrompts, fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";

export const authoredAnswerPrompt = "steamed white rice, sliced beef, blanched spinach, red gochujang sauce, a fried egg";

export const authoredPayload = {
  menuName: fixtureRecipe.title,
  slots: fixturePublicData.slots.map(({ id, label, options }, index) => {
    const ordered = [...options.slice(index), ...options.slice(0, index)];
    return {
      label,
      options: ordered.map((option) => ({ label: option.label, foodTag: fixtureOptionPrompts[id][option.id] })),
      answerIndex: ordered.findIndex((option) => option.id === fixtureRecipe.slots[index].optionId),
    };
  }),
};

export const authoredSource: GroundedRecipeSource = {
  id: "grounded-bibimbap-source",
  menuName: authoredPayload.menuName,
  menuNameEn: "Beef Bibimbap",
  sourceUrl: "https://recipes.example.test/bibimbap",
  slots: authoredPayload.slots.map(({ label, options, answerIndex }) => ({
    label,
    answer: options[answerIndex],
  })),
};

export const threeSlotPayload = {
  menuName: authoredPayload.menuName,
  slots: authoredPayload.slots.slice(0, 3).map(({ label, options, answerIndex }) => {
    const answer = options[answerIndex];
    const choices = options.filter((option, index) => option === answer || index < (answerIndex === 4 ? 3 : 4));
    return { label, options: choices, answerIndex: choices.indexOf(answer) };
  }),
};

export const threeSlotSource = {
  ...authoredSource,
  basePromptEn: baseImagePrompt("white ceramic bowl", "warm wooden tabletop"),
  fixedFoodTagsEn: ["red gochujang sauce", "a fried egg"],
  slots: authoredSource.slots.slice(0, 3),
} satisfies GroundedRecipeSource;

export function completedRecipe(payload: unknown = authoredPayload) {
  return {
    status: "completed",
    output: [
      { type: "reasoning" },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] },
    ],
  };
}

export function canonicalKimchiPayload(source: GroundedRecipeSource) {
  const distractors = [
    [
      { ingredientKey: "napa-cabbage", foodTag: "pale steamed napa cabbage leaves" },
      { ingredientKey: "mustard-leaf-kimchi", foodTag: "dark red mustard greens kimchi" },
      { ingredientKey: "cabbage", foodTag: "wilted curled green cabbage leaves" },
    ],
    [
      { ingredientKey: "pork-shoulder", foodTag: "lean sliced pork shoulder" },
      { ingredientKey: "fish-cake", foodTag: "folded tan fish cake strips" },
      { ingredientKey: "sausage", foodTag: "round pink sausage slices" },
    ],
    [
      { ingredientKey: "egg", foodTag: "halved egg with golden yolk" },
      { ingredientKey: "fried-tofu", foodTag: "golden fried tofu pockets" },
      { ingredientKey: "soft-tofu", foodTag: "irregular white soft tofu curds" },
    ],
  ];
  return {
    menuName: source.menuName,
    slots: source.slots.map(({ label, answer }, index) => {
      const options = [...distractors[index]];
      options.splice(index, 0, { ingredientKey: answer.ingredientKey!, foodTag: answer.foodTag });
      return { label, options, answerIndex: index };
    }),
  };
}

export function chineseBlueprint(puzzleDate: string) {
  return {
    puzzleDate,
    sourceId: "young-chow-fried-rice",
    dishNameKo: "양저우 볶음밥",
    basePromptEn: "Loose grains of wok-fried rice, tossed with scrambled eggs, green peas, and cubes of Chinese roast pork.",
    baseIngredientKeys: [] as string[],
    scenePromptEn: "A close-up from just above a white ceramic plate, with soft window light and a neutral backdrop.",
    correctKeys: ["whole_shrimp", "green_onion", "lettuce"],
    ingredients: [
      ["whole_shrimp", "Small whole shrimp curl into pale pink arcs among the grains."],
      ["green_onion", "Fine scallion rings are scattered across the surface."],
      ["carrot", "Tender orange cubes of carrot are mixed through the grains."],
      ["lettuce", "Short ribbons of wilted lettuce are folded into the top."],
      ["corn", "Small yellow sweetcorn kernels sit between the grains."],
      ["mussel", "Glossy mussel meat peeks out from the surface."],
      ["zucchini", "Slender half-moons of zucchini are mixed near the center."],
      ["bacon", "Crisp bacon bits are scattered across the mound."],
      ["soft_boiled_egg", "A halved soft-boiled egg rests along the side."],
      ["bean_sprouts", "Pale blanched bean sprouts arc between the grains."],
      ["bell_pepper", "Diced sweet peppers are folded into the grains."],
      ["enoki_mushroom", "Small tufts of tender enoki mushrooms are mixed in."],
    ].map(([canonicalKey, dishPromptEn]) => ({ canonicalKey, dishPromptEn })),
  };
}

export function blueprintResponsePayload({
  basePromptEn, scenePromptEn, placementPositionsEn, correctKeys, ingredients,
}: DailyPuzzleBlueprint) {
  const byKey = new Map(ingredients.map((ingredient) => [ingredient.canonicalKey, ingredient]));
  return {
    basePromptEn,
    scenePromptEn,
    ...(placementPositionsEn && { placementPositionsEn }),
    answerIngredients: correctKeys.map((key) => {
      const ingredient = byKey.get(key);
      if (!ingredient) throw new Error(`Missing fixture answer ${key}`);
      return ingredient;
    }),
    distractorIngredients: ingredients.filter(({ canonicalKey }) => !correctKeys.includes(canonicalKey)),
  };
}

export function placementEvidence(keys: string[], selected = [
  ["green_onion", "lettuce", "whole_shrimp"], ["carrot", "green_onion", "lettuce"],
  ["carrot", "corn", "lettuce"], ["carrot", "corn", "mussel"], ["bacon", "bell_pepper", "corn"],
]) {
  return {
    images: keys.map((comboKey, index) => ({
      comboKey, readable: true, dish: "preserved", garnish: "none", reason: "The fixed base is recognizable.",
      ingredients: selected[index].map((canonicalKey) => ({
        canonicalKey, visibility: "visible", observation: `Distinct outline of ${canonicalKey}`,
      })),
    })),
    replacements: keys.slice(1, 4).map((toComboKey, index) => ({
      fromComboKey: keys[index], toComboKey, distinction: "distinct", reason: "Color changes and the other cues remain.",
    })),
    reason: "세 교체 모두 비교할 수 있습니다.", correction: null as string | null,
    scores: { visibility: 32, distinction: 24, consistency: 18, finish: 7 },
  };
}
