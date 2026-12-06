import { createHash } from "node:crypto";

import { z } from "zod";

import { MENU_NAME_MAX_LENGTH } from "@/entities/puzzle/model/menu-calendar";
import { blueprintCuisineCategories, type BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";

import { isEnglishMenuName, isKoreanMenuName, normalizedMenuName } from "./recipe-source-names";

export const LLM_MENU_POLICY = "llm-menu-v1";

const LLM_MENU_ID_PREFIX = "llm-";
const LLM_MENU_ID_PATTERN = new RegExp(`^${LLM_MENU_ID_PREFIX}[0-9a-f]{64}$`);

const menuName = z.string().min(1).max(MENU_NAME_MAX_LENGTH);
export const llmMenuMetadataSchema = z.strictObject({
  menuName,
  menuNameEn: menuName,
  category: z.enum(blueprintCuisineCategories),
});

export const llmMenuSourceSchema = llmMenuMetadataSchema.extend({
  policy: z.literal(LLM_MENU_POLICY),
  id: z.string().regex(LLM_MENU_ID_PATTERN),
  menuName: menuName.refine(isKoreanMenuName),
  menuNameEn: menuName.trim().refine(isEnglishMenuName),
});

export type LlmMenuSource = z.infer<typeof llmMenuSourceSchema>;
export type LlmMenuRequest = {
  date: string;
  excludedNames: string[];
} & ({ category: BlueprintCuisine } | { menuName: string });

export function createLlmMenuSource(value: unknown): LlmMenuSource | undefined {
  const parsed = llmMenuMetadataSchema.safeParse(value);
  if (!parsed.success || !isKoreanMenuName(parsed.data.menuName) ||
      !isEnglishMenuName(parsed.data.menuNameEn)) return undefined;
  // Keep the stored identifier derived from the same Korean-name key.
  const id = createHash("sha256").update(normalizedMenuName(parsed.data.menuName)).digest("hex");
  return { policy: LLM_MENU_POLICY, id: `${LLM_MENU_ID_PREFIX}${id}`, ...parsed.data, menuNameEn: parsed.data.menuNameEn.trim() };
}
