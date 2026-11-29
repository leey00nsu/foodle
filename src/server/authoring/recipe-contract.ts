import { z } from "zod";

import type { PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle";
import { composeFoodTagPrompt, normalizeFoodTag } from "@/server/generation/food-tag-prompt";
import type { OptionPrompts } from "@/server/generation/image-profile";
import { toKstDate } from "@/shared/lib/kst-date";

import type { GroundedRecipeSource } from "./recipe-sources";

export type AuthoredRecipe = {
  publicData: PuzzlePublicData;
  answerRecipe: RecipeAnswer;
  optionPrompts: OptionPrompts;
  generationPrompt: string;
  basePromptEn?: string;
};

export const authoredRecipeSchema = z.strictObject({
  menuName: z.string(),
  slots: z.array(z.strictObject({
    label: z.string(),
    options: z.array(z.strictObject({ label: z.string(), foodTag: z.string() })).length(5),
    answerIndex: z.int().min(0).max(4),
  })).length(5),
});

const photoStyle = /\b(?:camera|studio shot|lens|depth of field|color grading|high contrast|moody|photo(?:s|realistic)?)\b/i;

function koreanLabel(value: string): string | undefined {
  if (/\p{C}|[\r\n\u2028\u2029]/u.test(value)) return undefined;
  const label = value.normalize("NFKC").trim().replace(/ +/g, " ");
  const koreanText = /^[가-힣0-9 .·()'\/-]+$/u;
  return label.length <= 60 && /[가-힣]/u.test(label) && koreanText.test(label) ? label : undefined;
}

export function parseAuthoredRecipe(payload: unknown, source?: GroundedRecipeSource): AuthoredRecipe | undefined {
  const parsed = authoredRecipeSchema.safeParse(payload);
  if (!parsed.success) return undefined;
  if (source && (parsed.data.menuName !== source.menuName || parsed.data.slots.length !== source.slots.length)) {
    return undefined;
  }
  const title = koreanLabel(parsed.data.menuName);
  if (!title) return undefined;

  const publicData: PuzzlePublicData = { slots: [] };
  const answerRecipe: RecipeAnswer = { title, slots: [] };
  const optionPrompts: OptionPrompts = {};
  const slotLabels = new Set<string>();
  const basePromptEn = source?.basePromptEn;

  for (const [slotIndex, slot] of parsed.data.slots.entries()) {
    if (source) {
      const fixed = source.slots[slotIndex];
      const answer = slot.options[slot.answerIndex];
      if (slot.label !== fixed.label || answer.label !== fixed.answer.label || answer.foodTag !== fixed.answer.foodTag) {
        return undefined;
      }
    }
    const slotId = `slot-${slotIndex + 1}`;
    const slotLabel = koreanLabel(slot.label);
    if (!slotLabel || slotLabel === title || slotLabels.has(slotLabel)) return undefined;
    slotLabels.add(slotLabel);

    const labels = new Set<string>();
    const tags = new Set<string>();
    const options: PuzzlePublicData["slots"][number]["options"] = [];
    const prompts: OptionPrompts[string] = {};

    for (const [optionIndex, option] of slot.options.entries()) {
      const id = `option-${optionIndex + 1}`;
      const label = koreanLabel(option.label);
      const tag = normalizeFoodTag(option.foodTag, basePromptEn != null);
      if (!label || label === title || !tag || tag.length > 100 || !/[a-z]/i.test(tag) ||
        photoStyle.test(tag.replaceAll("-", " ")) || labels.has(label) || tags.has(tag.toLowerCase())) {
        return undefined;
      }
      labels.add(label);
      tags.add(tag.toLowerCase());
      options.push({ id, label });
      prompts[id] = tag;
    }

    const answer = options[slot.answerIndex];
    publicData.slots.push({ id: slotId, label: slotLabel, options });
    answerRecipe.slots.push({ slotId, slotLabel, optionId: answer.id, optionLabel: answer.label });
    optionPrompts[slotId] = prompts;
  }

  const generationPrompt = composeFoodTagPrompt(publicData.slots, answerRecipe.slots, optionPrompts, basePromptEn);
  if (!generationPrompt) return undefined;
  return {
    publicData, answerRecipe, optionPrompts, generationPrompt,
    ...(basePromptEn == null ? {} : { basePromptEn }),
  };
}

export const authoringDateSchema = z.iso.date().refine((date) => !date.startsWith("0000-"));

export function defaultAuthoringDate(now: Date) {
  return toKstDate(new Date(now.getTime() + 86_400_000));
}

export const reviewEvidenceSchema = z.strictObject({
  reviewer: z.string().trim().min(1).max(120),
  attempts: z.int().min(1).max(3),
  blind: z.literal(true),
  evidence: z.string().trim().min(1).max(1000),
});
export type ReviewEvidence = z.infer<typeof reviewEvidenceSchema>;
