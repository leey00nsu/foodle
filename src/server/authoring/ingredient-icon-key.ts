const aliases = new Map<string, string>([
  ["계란", "달걀"],
  ["표고", "표고버섯"],
  ["팽이", "팽이버섯"],
]);

export function normalizedIngredientLabel(label: string): string {
  return label.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function ingredientIconKey(label: string): string {
  const normalized = normalizedIngredientLabel(label);
  return aliases.get(normalized) ?? normalized;
}
