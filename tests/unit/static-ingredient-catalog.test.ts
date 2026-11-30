import { readFileSync, readdirSync } from "node:fs";

import { expect, it } from "vitest";

import { normalizedMenuName, sourceNames } from "@/server/authoring/recipe-source-names";
import {
  hasStaticRecipeIngredients,
  staticIngredientCatalog,
  staticIngredientForKey,
} from "@/server/authoring/static-ingredient-catalog";
import { staticRecipeSources } from "@/server/authoring/static-recipe-sources";
import { composeFoodTagPrompt } from "@/server/generation/food-tag-prompt";

it("serves all 120 registered ingredients as distinct opaque WebP files with alpha", () => {
  const publicRoot = new URL("../../public/", import.meta.url);
  const actualFiles = readdirSync(new URL("foodle-art/ingredients/", publicRoot)).sort();
  expect(staticIngredientCatalog.map(({ id }) => id)).toEqual(Array.from({ length: 120 }, (_, index) => index + 1));
  expect(new Set(staticIngredientCatalog.map(({ key }) => key)).size).toBe(120);
  expect(new Set(staticIngredientCatalog.map(({ label }) => label)).size).toBe(120);
  expect(staticIngredientCatalog.map(({ iconUrl }) => iconUrl.split("/").at(-1)).sort()).toEqual(actualFiles);
  expect(staticIngredientForKey("pork_belly")).toMatchObject({ id: 1, label: "삼겹살", nameEn: "pork belly" });
  expect(staticIngredientForKey("soft_boiled_egg")).toMatchObject({
    id: 73, label: "반숙 삶은 계란", nameEn: "soft boiled egg",
  });
  expect(staticIngredientForKey("udon_noodles")).toMatchObject({ id: 90, label: "우동면", nameEn: "udon noodles" });
  expect(staticIngredientForKey("honeycomb")).toMatchObject({ id: 120, label: "꿀벌집", nameEn: "honeycomb" });
  expect(staticIngredientForKey("egg")).toBeUndefined();
  expect(staticIngredientForKey("hard_boiled_egg")).toBeUndefined();

  for (const { iconUrl } of staticIngredientCatalog) {
    expect(iconUrl).toMatch(/^\/foodle-art\/ingredients\/[a-f0-9]{24}\.webp$/);
    const bytes = readFileSync(new URL(iconUrl.slice(1), publicRoot));
    expect(bytes.toString("ascii", 0, 4), iconUrl).toBe("RIFF");
    expect(bytes.readUInt32LE(4) + 8, iconUrl).toBe(bytes.length);
    expect(bytes.toString("ascii", 8, 12), iconUrl).toBe("WEBP");
    const encoding = bytes.toString("ascii", 12, 16);
    const hasAlpha = encoding === "VP8X" ? (bytes[20] & 0x10) !== 0 :
      encoding === "VP8L" && (bytes.readUInt32LE(21) & 0x10000000) !== 0;
    expect(hasAlpha, iconUrl).toBe(true);
  }
});

it("has at least 32 independent grounded menu identities with three catalog clues each", () => {
  expect(staticRecipeSources.length).toBeGreaterThanOrEqual(32);
  expect(new Set(staticRecipeSources.map(({ id }) => id)).size).toBe(staticRecipeSources.length);
  expect(new Set(staticRecipeSources.map(({ sourceUrl }) => sourceUrl)).size).toBe(staticRecipeSources.length);
  const usedNames = new Set<string>();
  for (const source of staticRecipeSources) {
    expect(source.sourceUrl).toMatch(/^https:\/\/www\.maangchi\.com\/recipe\/[a-z-]+$/);
    expect(hasStaticRecipeIngredients(source), source.id).toBe(true);
    const names = new Set(sourceNames(source).map(normalizedMenuName));
    for (const name of names) {
      expect(usedNames.has(name), source.id + " " + name).toBe(false);
      usedNames.add(name);
    }
    const slots = source.slots.map((_, index) => ({ id: String(index) }));
    const choices = slots.map(({ id }) => ({ slotId: id, optionId: "answer" }));
    const tags = Object.fromEntries(source.slots.map(({ answer }, index) => [index, { answer: answer.foodTag }]));
    expect(composeFoodTagPrompt(slots, choices, tags, source.basePromptEn, source.fixedFoodTagsEn), source.id).toBeDefined();
    for (const { answer } of source.slots) expect(answer.foodTag, source.id).not.toMatch(/\bhard[- ]boiled\b/i);
  }
  const tteokbokki = staticRecipeSources.find(({ id }) => id === "tteokbokki")!;
  expect(tteokbokki.slots.map(({ answer }) => answer.ingredientKey))
    .toEqual(["rice_cake_stick", "fish_cake", "green_onion"]);
  expect(tteokbokki.fixedFoodTagsEn?.join(" ")).toMatch(/hard-boiled egg/);
  expect(sourceNames(tteokbokki).map(normalizedMenuName)).toContain("국물떡볶이");
});
