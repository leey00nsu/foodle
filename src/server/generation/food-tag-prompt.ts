import type { CookSelection, PuzzleSlot } from "@/entities/puzzle";
import type { OptionPrompts } from "./image-profile";

export const FOOD_TAG_PROMPT_VERSION = "food-tags-v1";

const TAG_SYNTAX = /^[a-z0-9]+(?:['-][a-z0-9]+)*(?: [a-z0-9]+(?:['-][a-z0-9]+)*)*$/i;
const PHOTOGRAPHY_TERMS = /\b(?:photograph(?:y|ic)?|lighting|daylight|backlit|background|backdrop|tabletop|bokeh|cinematic|aesthetic|mood|ambience|overhead|top down|flat lay|camera angle|close up|golden hour|(?:soft|sharp|selective) focus|depth of field|rim light|window light)\b/i;

export function normalizeFoodTag(value: unknown): string | undefined {
  if (typeof value !== "string" || /[\r\n\u2028\u2029]/.test(value)) return undefined;
  const tag = value.trim().replace(/[ \t]+/g, " ");
  if (!TAG_SYNTAX.test(tag) || PHOTOGRAPHY_TERMS.test(tag.replaceAll("-", " "))) return undefined;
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
