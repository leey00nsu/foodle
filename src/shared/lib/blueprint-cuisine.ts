export const blueprintCuisineOptions = [
  ["korean", "한식"],
  ["chinese", "중식"],
  ["western", "양식"],
  ["japanese", "일식"],
  ["dessert", "디저트"],
  ["mexican", "멕시코"],
  ["vietnamese", "베트남"],
  ["other", "기타"],
] as const;

export const blueprintCuisineCategories = blueprintCuisineOptions.map(([category]) => category);
export type BlueprintCuisine = typeof blueprintCuisineOptions[number][0];

export const blueprintCuisineLabels = Object.fromEntries(blueprintCuisineOptions) as Record<BlueprintCuisine, string>;
