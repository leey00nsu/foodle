import { createHash } from "node:crypto";

import type { CatalogMenu, CatalogTotals, CookbookCategory } from "@/entities/puzzle/model/cookbook-catalog";

import { normalizedMenuName, sourceNames } from "./authoring/recipe-source-names";
import { groundedRecipeSources } from "./authoring/recipe-sources";

const COOKBOOK_ID_NAMESPACE = "foodle-cookbook-v1:";

const desserts = new Set(["patbingsu", "yaksik"]);

function menuCategory(id: string): CookbookCategory {
  return desserts.has(id) ? "dessert" : "korean";
}

function catalogId(sourceId: string) {
  return createHash("sha256").update(COOKBOOK_ID_NAMESPACE + sourceId).digest("hex");
}

export function getCookbookCatalog(): CatalogMenu[] {
  return groundedRecipeSources.map(({ id }) => ({ id: catalogId(id), category: menuCategory(id) }));
}

export function getCookbookTotals(catalog = getCookbookCatalog()): CatalogTotals {
  const totals: CatalogTotals = {};
  for (const { category } of catalog) {
    totals[category] = (totals[category] ?? 0) + 1;
  }
  return totals;
}

function findByName(name: string) {
  const normalized = normalizedMenuName(name);
  return groundedRecipeSources.find((source) =>
    sourceNames(source).some((candidate) => normalizedMenuName(candidate) === normalized),
  );
}

export function findCookbookMenu(internalMenuName: string, answerTitle: string): CatalogMenu | undefined {
  const source = groundedRecipeSources.find(({ id }) => id === internalMenuName)
    ?? findByName(internalMenuName)
    ?? findByName(answerTitle);
  return source ? { id: catalogId(source.id), category: menuCategory(source.id) } : undefined;
}
