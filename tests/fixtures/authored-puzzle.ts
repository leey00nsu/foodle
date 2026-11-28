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

export function completedRecipe(payload: unknown = authoredPayload) {
  return {
    status: "completed",
    output: [
      { type: "reasoning" },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(payload) }] },
    ],
  };
}
