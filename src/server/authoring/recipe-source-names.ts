import type { GroundedRecipeSource } from "./recipe-sources";

export function normalizedMenuName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

export function sourceNames(source: GroundedRecipeSource) {
  return [source.menuName, ...source.aliases];
}
