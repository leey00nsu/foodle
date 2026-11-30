import { asc, inArray } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { ingredientCatalog } from "@/server/db/schema";

import { ingredientIconKey, normalizedIngredientLabel } from "./ingredient-icon-key";

export type CatalogIngredient = typeof ingredientCatalog.$inferSelect;

export type RecipeCatalogIngredient =
  | Pick<CatalogIngredient, "key" | "label" | "pixelPrompt">
  | { id: number; key: string; label: string; nameEn: string };

export function loadIngredientCatalog(database: FoodleDatabase): Promise<CatalogIngredient[]> {
  return database.select().from(ingredientCatalog).orderBy(asc(ingredientCatalog.key));
}

export async function findCatalogLegacyKeys(database: FoodleDatabase, labelsByKey: Map<string, string>) {
  const rows = await database.select().from(ingredientCatalog)
    .where(inArray(ingredientCatalog.key, [...labelsByKey.keys()]));
  const byKey = new Map(rows.map(({ key, label, legacyAliases }) => [key, [label, ...legacyAliases]]));
  return new Map([...labelsByKey].map(([key, label]) => {
    const names = [label, ...(byKey.get(key) ?? [])];
    const legacyKeys = new Set(names.flatMap((name) => [ingredientIconKey(name), normalizedIngredientLabel(name)]));
    legacyKeys.delete(key);
    return [key, [...legacyKeys]];
  }));
}
