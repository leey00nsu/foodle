import { z } from "zod";

import { INGREDIENT_SELECTION_COUNT, LEGACY_FIVE_SLOT_COUNT, LEGACY_THREE_SLOT_COUNT } from "@/entities/puzzle/model/game-rules";
const supportedSelectionCounts: readonly number[] = [
  INGREDIENT_SELECTION_COUNT, LEGACY_THREE_SLOT_COUNT, LEGACY_FIVE_SLOT_COUNT,
];

const COOK_SELECTION_ID_MAX_LENGTH = 100;

const selectionSchema = z.object({
  slotId: z.string().min(1).max(COOK_SELECTION_ID_MAX_LENGTH),
  optionId: z.string().min(1).max(COOK_SELECTION_ID_MAX_LENGTH),
});

export const cookInputSchema = z
  .object({
    puzzleId: z.uuid(),
    submissionId: z.uuid(),
    selections: z.array(selectionSchema).refine(
      (selections) => supportedSelectionCounts.includes(selections.length),
      "선택은 세 개 또는 다섯 개여야 합니다.",
    ),
  })
  .superRefine((value, context) => {
    if (new Set(value.selections.map((selection) => selection.slotId)).size !== value.selections.length) {
      context.addIssue({
        code: "custom",
        path: ["selections"],
        message: "각 슬롯은 한 번씩만 선택해야 합니다.",
      });
    }
  });

export type CookInput = z.infer<typeof cookInputSchema>;

export function normalizeSelections(selections: readonly CookInput["selections"][number][]) {
  return [...selections].sort(({ slotId: left }, { slotId: right }) => {
    if (left === right) return 0;
    return left < right ? -1 : 1;
  });
}
