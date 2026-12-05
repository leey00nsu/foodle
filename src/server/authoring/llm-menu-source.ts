import { createHash } from "node:crypto";

import { z } from "zod";

import { MENU_NAME_MAX_LENGTH } from "@/entities/puzzle/model/menu-calendar";
import { blueprintCuisineCategories, type BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";

import { normalizedMenuName } from "./recipe-source-names";

export const LLM_MENU_POLICY = "llm-menu-v1";
const LLM_MENU_ALIAS_LIMIT = 8;

const LLM_MENU_ID_PREFIX = "llm-";
const LLM_MENU_ID_PATTERN = new RegExp(`^${LLM_MENU_ID_PREFIX}[0-9a-f]{64}$`);

const menuName = z.string().trim().min(1).max(MENU_NAME_MAX_LENGTH);
export const llmMenuMetadataSchema = z.strictObject({
  menuName,
  category: z.enum(blueprintCuisineCategories),
  aliases: z.array(menuName).max(LLM_MENU_ALIAS_LIMIT),
});

export const llmMenuSourceSchema = llmMenuMetadataSchema.extend({
  policy: z.literal(LLM_MENU_POLICY),
  id: z.string().regex(LLM_MENU_ID_PATTERN),
});

export type LlmMenuSource = z.infer<typeof llmMenuSourceSchema>;
export type LlmMenuRequest = {
  date: string;
  excludedNames: string[];
} & ({ category: BlueprintCuisine } | { menuName: string });

export function createLlmMenuSource(value: unknown): LlmMenuSource | undefined {
  const parsed = llmMenuMetadataSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const { menuName, category, aliases } = parsed.data;
  const normalized = normalizedMenuName(menuName);
  if (!normalized || aliases.some((alias) => !normalizedMenuName(alias))) return undefined;
  const seen = new Set([normalized]);
  const distinctAliases = aliases.filter((alias) => {
    const key = normalizedMenuName(alias);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const id = createHash("sha256").update(normalized).digest("hex");
  return { policy: LLM_MENU_POLICY, id: `${LLM_MENU_ID_PREFIX}${id}`, menuName, category, aliases: distinctAliases };
}
