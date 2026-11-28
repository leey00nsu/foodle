import type { CookSelection, PuzzleSlot } from "@/entities/puzzle";
import type { OptionPrompts } from "./image-profile";

export const FOOD_TAG_PROMPT_VERSION = "food-tags-v1";

const TAG_SYNTAX = /^[a-z0-9]+(?:['-][a-z0-9]+)*(?: [a-z0-9]+(?:['-][a-z0-9]+)*)*$/i;
const PHOTOGRAPHY_TERMS = /\b(?:photograph(?:y|ic)?|lighting|illumination|daylight|backlit|background|backdrop|tabletop|bokeh|cinematic|aesthetic|mood|ambience|overhead|top down|flat lay|camera angle|close up|golden hour|(?:soft|sharp|selective) focus|depth of field|rim light|window light)\b/i;

const QUALITIES = /\b(?:[248]k|ultra hd|high (?:quality|resolution|definition)|premium quality|photorealistic|delicious(?: looking)?|appeti[sz]ing|smoky aroma|truffle scent)\b/i;
const PLATING_TERMS = /\b(?:(?:white|black|wooden|ceramic|porcelain|glass|metal|stoneware|paper|plastic|serving) (?:plates?|bowls?|platters?|trays?|cups?|dishes)|(?:served|plated) (?:on|in) (?:[a-z]+ ){0,3}(?:plates?|bowls?|platters?|trays?|cups?|dishes)|wooden cutting board)\b/i;
const SCENE_TERMS = /\b(?:rustic|modern|fancy) (?:restaurant|kitchen|cafe)\b/i;
const forbiddenTerms = [PHOTOGRAPHY_TERMS, QUALITIES, PLATING_TERMS, SCENE_TERMS];

export function normalizeFoodTag(value: unknown): string | undefined {
  if (typeof value !== "string" || /[\r\n\u2028\u2029]/.test(value)) return undefined;
  const tag = value.trim().replace(/[ \t]+/g, " ");
  const words = tag.replaceAll("-", " ");
  if (!TAG_SYNTAX.test(tag) || forbiddenTerms.some((pattern) => pattern.test(words))) return undefined;
  return tag;
}

export function composeFoodTagPrompt(
  slots: readonly Pick<PuzzleSlot, "id">[],
  selections: readonly CookSelection[],
  optionPrompts: OptionPrompts | null,
): string | undefined {
  const optionBySlot = new Map(selections.map(({ slotId, optionId }) => [slotId, optionId]));
  if (slots.length === 0 || selections.length !== slots.length || optionBySlot.size !== slots.length) {
    return undefined;
  }

  const tags: string[] = [];
  for (const { id } of slots) {
    const optionId = optionBySlot.get(id);
    const tag = optionId === undefined ? undefined : normalizeFoodTag(optionPrompts?.[id]?.[optionId]);
    if (!tag) return undefined;
    tags.push(tag);
  }
  return tags.join(", ");
}
