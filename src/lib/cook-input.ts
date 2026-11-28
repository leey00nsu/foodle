import { z } from "zod";

const selectionSchema = z.object({
  slotId: z.string().min(1).max(100),
  optionId: z.string().min(1).max(100),
});

export const cookInputSchema = z
  .object({
    puzzleId: z.uuid(),
    submissionId: z.uuid(),
    selections: z.array(selectionSchema).length(5),
  })
  .superRefine((value, context) => {
    if (new Set(value.selections.map((selection) => selection.slotId)).size !== 5) {
      context.addIssue({
        code: "custom",
        path: ["selections"],
        message: "각 슬롯은 한 번씩만 선택해야 합니다.",
      });
    }
  });

export type CookInput = z.infer<typeof cookInputSchema>;

export function normalizeSelections(selections: CookInput["selections"]) {
  return [...selections].sort(({ slotId: left }, { slotId: right }) => {
    if (left === right) return 0;
    return left < right ? -1 : 1;
  });
}
