import { createHash } from "node:crypto";

import { z } from "zod";

import { blueprintCuisineCategories, type BlueprintCuisine } from "@/shared/lib/blueprint-cuisine";

import { normalizedMenuName } from "./recipe-source-names";

const menuName = z.string().trim().min(1).max(60);
export const llmMenuMetadataSchema = z.strictObject({
  menuName,
  category: z.enum(blueprintCuisineCategories),
  aliases: z.array(menuName).max(8),
});

export const llmMenuSourceSchema = llmMenuMetadataSchema.extend({
  policy: z.literal("llm-menu-v1"),
  id: z.string().regex(/^llm-[0-9a-f]{64}$/),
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
  return { policy: "llm-menu-v1", id: `llm-${id}`, menuName, category, aliases: distinctAliases };
}
