export const cookbookCategories = {
  korean: "한식",
  dessert: "디저트",
} as const;

export type CookbookCategory = keyof typeof cookbookCategories;
export type CatalogMenu = { id: string; category: CookbookCategory };
export type CatalogTotals = Partial<Record<CookbookCategory, number>>;

export function isCookbookCategory(value: unknown): value is CookbookCategory {
  return typeof value === "string" && Object.hasOwn(cookbookCategories, value);
}
