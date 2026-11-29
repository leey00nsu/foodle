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
  aliases: ["돌솥 비빔밥"],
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
