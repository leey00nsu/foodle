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
