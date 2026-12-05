export const LEGACY_PIXEL_INGREDIENT_LABEL_MAX_LENGTH = 16;
export const LEGACY_PIXEL_INGREDIENT_PROMPT_MAX_LENGTH = 60;

export type CatalogIngredient = Readonly<{
  id: number;
  key: string;
  label: string;
  nameEn: string;
  iconUrl: string;
}>;
