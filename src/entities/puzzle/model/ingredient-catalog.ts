export const LEGACY_PIXEL_INGREDIENT_LABEL_MAX_LENGTH = 16;
export const LEGACY_PIXEL_INGREDIENT_PROMPT_MAX_LENGTH = 60;

export const STATIC_INGREDIENT_CATALOG_VERSION = "static-ingredients-v1";
export const STATIC_INGREDIENT_CATALOG_V2_VERSION = "static-ingredients-v2";
export type StaticIngredientCatalogVersion =
  | typeof STATIC_INGREDIENT_CATALOG_VERSION
  | typeof STATIC_INGREDIENT_CATALOG_V2_VERSION;

export type CatalogIngredient = Readonly<{
  id: number;
  key: string;
  label: string;
  nameEn: string;
  iconUrl: string;
}>;
