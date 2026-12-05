import { z } from "zod";

import { LEGACY_FIVE_SLOT_COUNT, LEGACY_THREE_SLOT_COUNT, MAX_ATTEMPTS } from "@/entities/puzzle/model/game-rules";
import { LEGACY_PIXEL_INGREDIENT_LABEL_MAX_LENGTH, LEGACY_PIXEL_INGREDIENT_PROMPT_MAX_LENGTH } from "@/entities/puzzle/model/ingredient-catalog";
import type { PuzzlePublicData, RecipeAnswer } from "@/entities/puzzle/model/contracts";
import {
  composeFoodTagPrompt,
  foodTagKey,
  MAX_FOOD_TAG_LENGTH,
  normalizeFixedFoodTags,
  normalizeFoodTag,
  normalizeVisibleFoodTag,
  overlapsFixedFoodTag,
} from "@/server/generation/food-tag-prompt";
import type { OptionPrompts } from "@/server/generation/image-profile";
import { buildIngredientPool } from "@/server/ingredient-pool";
import { hasSupportedCalendarYear } from "@/shared/lib/calendar-date";
import { DAY_MS, toKstDate } from "@/shared/lib/kst-date";

import type { RecipeCatalogIngredient } from "./ingredient-catalog";
import { ingredientIconKey } from "./ingredient-icon-key";
import type { GroundedRecipeSource } from "./recipe-sources";

export type AuthoredRecipe = {
  publicData: PuzzlePublicData;
  answerRecipe: RecipeAnswer;
  optionPrompts: OptionPrompts;
  generationPrompt: string;
  basePromptEn?: string;
  fixedFoodTagsEn?: readonly string[];
  ingredientPixelPrompts?: Record<string, string>;
  ingredientKeys?: Record<string, string>;
};

const foodOption = z.strictObject({ label: z.string(), foodTag: z.string() });
const pixelFoodOption = foodOption.extend({ shortLabel: z.string(), pixelPrompt: z.string() });

function makeAuthoredRecipeSchema<T extends z.ZodType>(
  slotCount: number, optionCount: number, option: T,
) {
  return z.strictObject({
    menuName: z.string(),
    slots: z.array(z.strictObject({
      label: z.string(),
      options: z.array(option).length(optionCount),
      answerIndex: z.int().min(0).max(optionCount - 1),
    })).length(slotCount),
  });
}

const legacyFiveSlotOptionCount = 5;
const legacyThreeSlotOptionCount = 4;

export const authoredRecipeSchema = makeAuthoredRecipeSchema(LEGACY_FIVE_SLOT_COUNT, legacyFiveSlotOptionCount, foodOption);
export const threeSlotAuthoredRecipeSchema = makeAuthoredRecipeSchema(LEGACY_THREE_SLOT_COUNT, legacyThreeSlotOptionCount, foodOption);
export const pixelAuthoredRecipeSchema = makeAuthoredRecipeSchema(LEGACY_THREE_SLOT_COUNT, legacyThreeSlotOptionCount, pixelFoodOption);
export function canonicalAuthoredRecipeSchema(ingredientKeys: readonly string[]) {
  return makeAuthoredRecipeSchema(LEGACY_THREE_SLOT_COUNT, legacyThreeSlotOptionCount, z.strictObject({
    ingredientKey: z.enum(ingredientKeys),
    foodTag: z.string(),
  }));
}

export function isStaticIngredientFoodTag(tag: string) {
  // The fixed catalog has a soft-boiled egg. A hard-boiled egg can appear only as a fixed cue.
  return !/\bhard[- ](?:boiled|cooked)\b/i.test(tag);
}

const photoStyle = /\b(?:camera|studio shot|lens|depth of field|color grading|high contrast|moody|photo(?:s|realistic)?)\b/i;

const irregularIngredientNouns: Readonly<Record<string, string>> = {
  halves: "half",
  leaves: "leaf",
  loaves: "loaf",
  mangoes: "mango",
  potatoes: "potato",
  tomatoes: "tomato",
};
const unchangedIngredientNouns = new Set(["molasses", "species", "series", "rooibos"]);

function normalizePixelPrompt(value: unknown): string | undefined {
  const tag = normalizeVisibleFoodTag(value)?.toLowerCase();
  if (!tag || tag.length > LEGACY_PIXEL_INGREDIENT_PROMPT_MAX_LENGTH || photoStyle.test(tag)) return undefined;

  // Ingredient prompts are noun phrases. Inflect the last word and keep its modifiers.
  return tag.replace(/[a-z]+$/, (noun) => {
    if (unchangedIngredientNouns.has(noun) || /(?:ss|us|is)$/.test(noun)) return noun;
    if (Object.hasOwn(irregularIngredientNouns, noun)) return irregularIngredientNouns[noun];
    if (/[^aeiou]ies$/.test(noun)) return noun.slice(0, -3) + "y";
    if (/(?:ches|shes|sses|xes|zzes)$/.test(noun)) return noun.slice(0, -2);
    return noun.replace(/s$/, "");
  });
}


const LEGACY_KOREAN_RECIPE_LABEL_MAX_LENGTH = 60;

function koreanLabel(value: unknown): string | undefined {
  if (typeof value !== "string" || /\p{C}|[\r\n\u2028\u2029]/u.test(value)) return undefined;
  const label = value.normalize("NFKC").trim().replace(/ +/g, " ");
  const koreanText = /^[가-힣0-9 .·()'\/-]+$/u;
  return label.length <= LEGACY_KOREAN_RECIPE_LABEL_MAX_LENGTH && /[가-힣]/u.test(label) && koreanText.test(label) ? label : undefined;
}

export function parseAuthoredRecipe(
  payload: unknown, source?: GroundedRecipeSource, pixel = false, catalog?: readonly RecipeCatalogIngredient[],
): AuthoredRecipe | undefined {
  const isThreeSlot = source?.slots.length === LEGACY_THREE_SLOT_COUNT;
  const isIngredientPool = source?.mode === "ingredient-pool";
  if ((isIngredientPool && !isThreeSlot) || (pixel && !isIngredientPool) || (catalog && !isIngredientPool)) return undefined;
  const catalogByKey = catalog && new Map(catalog.map((ingredient) => [ingredient.key, ingredient]));
  const schema = catalog
    ? canonicalAuthoredRecipeSchema(catalog.map(({ key }) => key))
    : pixel ? pixelAuthoredRecipeSchema : isThreeSlot ? threeSlotAuthoredRecipeSchema : authoredRecipeSchema;
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return undefined;
  if (source && (parsed.data.menuName !== source.menuName || parsed.data.slots.length !== source.slots.length)) {
    return undefined;
  }
  const title = koreanLabel(parsed.data.menuName);
  if (!title) return undefined;

  const publicData: PuzzlePublicData = { slots: [] };
  const answerRecipe: RecipeAnswer = { title, slots: [] };
  const optionPrompts: OptionPrompts = {};
  const pixelPrompts: OptionPrompts = {};
  const canonicalKeys: OptionPrompts = {};
  const slotLabels = new Set<string>();
  const basePromptEn = source?.basePromptEn;
  const fixedFoodTagsEn = isThreeSlot
    ? normalizeFixedFoodTags(source?.fixedFoodTagsEn)
    : undefined;
  if (isThreeSlot && !fixedFoodTagsEn) return undefined;
  const recipeTags = new Set<string>();
  const poolLabels = new Set<string>();
  const iconPrompts = new Set<string>();

  for (const [slotIndex, slot] of parsed.data.slots.entries()) {
    if (source) {
      const fixed = source.slots[slotIndex];
      const answer = slot.options[slot.answerIndex];
      if (slot.label !== fixed.label || answer.foodTag !== fixed.answer.foodTag) return undefined;
      if ("ingredientKey" in answer) {
        if (answer.ingredientKey !== fixed.answer.ingredientKey) return undefined;
      } else {
        if (answer.label !== fixed.answer.label) return undefined;
        if (pixel && (!fixed.answer.pixel || !("shortLabel" in answer) || !("pixelPrompt" in answer) ||
          answer.shortLabel !== fixed.answer.pixel.shortLabel ||
          normalizePixelPrompt(answer.pixelPrompt) !== fixed.answer.pixel.pixelPrompt)) return undefined;
      }
    }
    const slotId = `slot-${slotIndex + 1}`;
    const slotLabel = koreanLabel(slot.label);
    if (!slotLabel || slotLabel === title || slotLabels.has(slotLabel)) return undefined;
    slotLabels.add(slotLabel);

    const labels = isIngredientPool ? poolLabels : new Set<string>();
    const tags = isThreeSlot ? recipeTags : new Set<string>();
    const options: PuzzlePublicData["slots"][number]["options"] = [];
    const prompts: OptionPrompts[string] = {};
    const pixelOptions: OptionPrompts[string] = {};
    const keyOptions: OptionPrompts[string] = {};

    for (const [optionIndex, option] of slot.options.entries()) {
      const id = `option-${optionIndex + 1}`;
      const canonical = "ingredientKey" in option ? catalogByKey?.get(option.ingredientKey) : undefined;
      const label = canonical?.label ??
        koreanLabel("shortLabel" in option ? option.shortLabel : "label" in option ? option.label : undefined);
      const tag = isThreeSlot
        ? normalizeVisibleFoodTag(option.foodTag)
        : normalizeFoodTag(option.foodTag, basePromptEn != null);
      if (!label || label === title || !tag || tag.length > MAX_FOOD_TAG_LENGTH || !/[a-z]/i.test(tag)
        || photoStyle.test(tag.replaceAll("-", " "))
        || (canonical && "nameEn" in canonical && !isStaticIngredientFoodTag(tag))
        || (fixedFoodTagsEn && overlapsFixedFoodTag(tag, fixedFoodTagsEn))) {
        return undefined;
      }
      const labelKey = canonical?.key ?? (pixel
        ? ingredientIconKey(label)
        : isIngredientPool ? label.replace(/[^\p{L}\p{N}]+/gu, "") : label);
      const tagKey = isThreeSlot ? foodTagKey(tag) : tag.toLowerCase();
      if (labels.has(labelKey) || tags.has(tagKey)) return undefined;
      if (canonical) {
        keyOptions[id] = canonical.key;
        if ("pixelPrompt" in canonical) pixelOptions[id] = canonical.pixelPrompt;
      } else if ("pixelPrompt" in option) {
        const visual = normalizePixelPrompt(option.pixelPrompt);
        if (label.length > LEGACY_PIXEL_INGREDIENT_LABEL_MAX_LENGTH || !visual) return undefined;
        const key = foodTagKey(visual);
        if (iconPrompts.has(key)) return undefined;
        iconPrompts.add(key);
        pixelOptions[id] = visual;
      }
      labels.add(labelKey);
      tags.add(tagKey);
      options.push({ id, label });
      prompts[id] = tag;
    }

    const answer = options[slot.answerIndex];
    publicData.slots.push({ id: slotId, label: slotLabel, options });
    answerRecipe.slots.push({ slotId, slotLabel, optionId: answer.id, optionLabel: answer.label });
    optionPrompts[slotId] = prompts;
    pixelPrompts[slotId] = pixelOptions;
    canonicalKeys[slotId] = keyOptions;
  }

  const generationPrompt = composeFoodTagPrompt(
    publicData.slots, answerRecipe.slots, optionPrompts, basePromptEn, fixedFoodTagsEn,
  );
  if (!generationPrompt) return undefined;
  if (isIngredientPool) publicData.ingredientPool = buildIngredientPool(publicData);
  const ingredientPixelPrompts = pixel && publicData.ingredientPool
    ? Object.fromEntries(publicData.ingredientPool.map(({ id, slotId, optionId }) => [
      id, pixelPrompts[slotId][optionId],
    ]))
    : undefined;
  const ingredientKeys = catalog && publicData.ingredientPool
    ? Object.fromEntries(publicData.ingredientPool.map(({ id, slotId, optionId }) => [
      id, canonicalKeys[slotId][optionId],
    ]))
    : undefined;
  return {
    publicData, answerRecipe, optionPrompts, generationPrompt,
    ...(basePromptEn == null ? {} : { basePromptEn }),
    ...(fixedFoodTagsEn == null ? {} : { fixedFoodTagsEn }),
    ...(ingredientPixelPrompts == null ? {} : { ingredientPixelPrompts }),
    ...(ingredientKeys == null ? {} : { ingredientKeys }),
  };
}

export const authoringDateSchema = z.iso.date().refine(hasSupportedCalendarYear);

export function defaultAuthoringDate(now: Date) {
  return toKstDate(new Date(now.getTime() + DAY_MS));
}

const REVIEWER_NAME_MAX_LENGTH = 120;
const BLIND_REVIEW_EVIDENCE_MAX_LENGTH = 1_000;

export const reviewEvidenceSchema = z.strictObject({
  reviewer: z.string().trim().min(1).max(REVIEWER_NAME_MAX_LENGTH),
  attempts: z.int().min(1).max(MAX_ATTEMPTS),
  blind: z.literal(true),
  evidence: z.string().trim().min(1).max(BLIND_REVIEW_EVIDENCE_MAX_LENGTH),
});
export type ReviewEvidence = z.infer<typeof reviewEvidenceSchema>;
