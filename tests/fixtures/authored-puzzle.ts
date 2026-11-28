import type { GroundedRecipeSource } from "@/server/authoring/recipe-sources";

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

export function completedRecipe(payload: unknown = authoredPayload) {
  return {
    status: "completed",
    output: [
      { type: "reasoning" },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] },
    ],
  };
}
