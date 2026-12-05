import type { CookSelection, PuzzlePublicData, PuzzleSlot } from "@/entities/puzzle/model/contracts";
import { resolveIngredientSelections } from "@/server/ingredient-pool";
import type { OptionPrompts } from "./image-profile";

export const FOOD_TAG_PROMPT_VERSION = "food-tags-v1";
export const SHARED_FOOD_TAG_PROMPT_VERSION = "food-tags-v2";
export const THREE_SLOT_FOOD_TAG_PROMPT_VERSION = "food-tags-v3";
export const INGREDIENT_POOL_FOOD_TAG_PROMPT_VERSION = "food-tags-v4";

export const MAX_FOOD_TAG_LENGTH = 100;
const FIXED_FOOD_TAG_COUNT = 2;

const vessels = [
  "black earthenware pot",
  "white ceramic bowl",
  "white ceramic plate",
  "shallow ceramic bowl",
  "clear glass bowl",
  "rectangular ceramic platter",
  "shallow metal pot",
] as const;
export type VesselName = (typeof vessels)[number];

const TABLETOP = "warm wooden tabletop";

export function baseImagePrompt(vessel: VesselName, tabletop?: typeof TABLETOP): string {
  return tabletop == null
    ? `${vessel}, even neutral lighting`
    : `${vessel}, ${tabletop}, even neutral lighting`;
}

const basePrompts = new Set(vessels.map((vessel) => baseImagePrompt(vessel)));
const tabletopPrompts = new Set(vessels.map((vessel) => baseImagePrompt(vessel, TABLETOP)));

export function isThreeSlotBasePrompt(value: string | null | undefined): value is string {
  return value != null && tabletopPrompts.has(value);
}

const SHARED_VESSEL_TERMS = /\b(?:(?:brass|ceramic|clay|copper|earthenware|glass|iron|metal|porcelain|steel|stoneware|wooden) (?:bowls?|dishes|pans?|plates?|platters?|pots?|saucepans?|trays?)|(?:serving|soup|stock|stew) pots?|(?:serving|soup) bowls?|(?:shallow|deep|wide|round|rectangular) (?:bowls?|plates?|platters?|pots?))\b/i;
const SHARED_LIGHT_TERMS = /\b(?:(?:ambient|artificial|ceiling|colored|coloured|diffused|dramatic|fill|key|neon|ring|studio|sun) lights?|(?:bright|dim|dramatic|harsh|warm|cool) lights?\s*$)\b/i;

const TAG_SYNTAX = /^[a-z0-9]+(?:['-][a-z0-9]+)*(?: [a-z0-9]+(?:['-][a-z0-9]+)*)*$/i;
const PHOTOGRAPHY_TERMS = /\b(?:photograph(?:y|ic)?|lighting|illumination|daylight|backlit|background|backdrop|tabletop|bokeh|cinematic|aesthetic|mood|ambience|overhead|top down|flat lay|camera angle|close up|golden hour|(?:soft|sharp|selective) focus|depth of field|rim light|window light)\b/i;

const QUALITIES = /\b(?:[248]k|ultra hd|high (?:quality|resolution|definition)|premium quality|photorealistic|delicious(?: looking)?|appeti[sz]ing|smoky aroma|truffle scent)\b/i;
const PLATING_TERMS = /\b(?:(?:white|black|wooden|ceramic|porcelain|glass|metal|stoneware|paper|plastic|serving) (?:plates?|bowls?|platters?|trays?|cups?|dishes)|(?:served|plated) (?:on|in) (?:[a-z]+ ){0,3}(?:plates?|bowls?|platters?|trays?|cups?|dishes)|wooden cutting board)\b/i;
const SCENE_TERMS = /\b(?:rustic|modern|fancy) (?:restaurant|kitchen|cafe)\b/i;
const forbiddenTerms = [PHOTOGRAPHY_TERMS, QUALITIES, PLATING_TERMS, SCENE_TERMS];
const NONVISIBLE_TERMS = /\b(?:a pinch of|aroma(?:tic)?|aromatic note|flavo[u]r(?:ing| profile)?|fragrance|hidden|invisible|scent|secret ingredient|taste)\b/i;

export function normalizeFoodTag(value: unknown, withSharedContext = false): string | undefined {
  if (typeof value !== "string" || /[\r\n\u2028\u2029]/.test(value)) return undefined;
  const tag = value.trim().replace(/[ \t]+/g, " ");
  const words = tag.replaceAll("-", " ");
  if (!TAG_SYNTAX.test(tag) || forbiddenTerms.some((pattern) => pattern.test(words)) ||
    (withSharedContext && (SHARED_VESSEL_TERMS.test(words) || SHARED_LIGHT_TERMS.test(words)))) return undefined;
  return tag;
}

export function normalizeVisibleFoodTag(value: unknown): string | undefined {
  const tag = normalizeFoodTag(value, true);
  if (!tag || tag.length > MAX_FOOD_TAG_LENGTH || !/[a-z]/i.test(tag) || NONVISIBLE_TERMS.test(tag.replaceAll("-", " "))) {
    return undefined;
  }
  return tag;
}

export function foodTagKey(tag: string): string {
  return tag.toLowerCase().replaceAll("-", " ");
}

export function overlapsFixedFoodTag(tag: string, fixedTags: readonly string[]): boolean {
  const option = ` ${foodTagKey(tag)} `;
  return fixedTags.some((fixed) => {
    const cue = ` ${foodTagKey(fixed)} `;
    return option.includes(cue) || cue.includes(option);
  });
}

export function normalizeFixedFoodTags(values: readonly string[] | null | undefined): [string, string] | undefined {
  if (!Array.isArray(values) || values.length !== FIXED_FOOD_TAG_COUNT) return undefined;
  const first = normalizeVisibleFoodTag(values[0]);
  const second = normalizeVisibleFoodTag(values[1]);
  if (!first || !second || overlapsFixedFoodTag(first, [second])) return undefined;
  return [first, second];
}

export function composeFoodTagPrompt(
  slots: readonly Pick<PuzzleSlot, "id">[],
  selections: readonly CookSelection[],
  optionPrompts: OptionPrompts | null,
  basePromptEn?: string | null,
  fixedFoodTagsEn?: readonly string[] | null,
): string | undefined {
  const optionBySlot = new Map(selections.map(({ slotId, optionId }) => [slotId, optionId]));
  if (slots.length === 0 || selections.length !== slots.length || optionBySlot.size !== slots.length) {
    return undefined;
  }
  const ordered: CookSelection[] = [];
  for (const { id } of slots) {
    const optionId = optionBySlot.get(id);
    if (optionId === undefined) return undefined;
    ordered.push({ slotId: id, optionId });
  }
  return composeOrderedFoodTagPrompt(ordered, optionPrompts, basePromptEn, fixedFoodTagsEn);
}

export function composePuzzleFoodTagPrompt(
  publicData: PuzzlePublicData,
  selections: readonly CookSelection[],
  optionPrompts: OptionPrompts | null,
  basePromptEn?: string | null,
  fixedFoodTagsEn?: readonly string[] | null,
): string | undefined {
  const { slots, ingredientPool } = publicData;
  if (!ingredientPool) {
    return composeFoodTagPrompt(slots, selections, optionPrompts, basePromptEn, fixedFoodTagsEn);
  }

  const ingredients = resolveIngredientSelections(ingredientPool, selections);
  if (!ingredients) return undefined;
  const ordered = slots.flatMap((slot) => slot.options
    .filter((option) => ingredients.some(({ slotId, optionId }) => slotId === slot.id && optionId === option.id))
    .map((option) => ({ slotId: slot.id, optionId: option.id })));
  if (ordered.length !== ingredients.length) return undefined;
  return composeOrderedFoodTagPrompt(ordered, optionPrompts, basePromptEn, fixedFoodTagsEn);
}

const fixedCueSelectionCount = 3;

function composeOrderedFoodTagPrompt(
  ordered: readonly CookSelection[],
  optionPrompts: OptionPrompts | null,
  basePromptEn?: string | null,
  fixedFoodTagsEn?: readonly string[] | null,
): string | undefined {
  const withSharedContext = basePromptEn != null;
  const hasFixedCues = ordered.length === fixedCueSelectionCount;
  const fixedTags = hasFixedCues ? normalizeFixedFoodTags(fixedFoodTagsEn) : undefined;
  if (hasFixedCues) {
    if (!fixedTags || !isThreeSlotBasePrompt(basePromptEn)) return undefined;
  } else if (fixedFoodTagsEn != null || (withSharedContext && !basePrompts.has(basePromptEn))) {
    return undefined;
  }

  const tags: string[] = [];
  for (const { slotId, optionId } of ordered) {
    const value = optionPrompts?.[slotId]?.[optionId];
    const tag = hasFixedCues ? normalizeVisibleFoodTag(value) : normalizeFoodTag(value, withSharedContext);
    if (!tag) return undefined;
    tags.push(tag);
  }
  if (fixedTags) {
    if (tags.some((tag) => overlapsFixedFoodTag(tag, fixedTags))
      || new Set(tags.map(foodTagKey)).size !== tags.length) return undefined;
    tags.push(...fixedTags);
  }
  if (withSharedContext) tags.push(basePromptEn);
  return tags.join(", ");
}
