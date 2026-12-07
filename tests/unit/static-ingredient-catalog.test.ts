import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

import { expect, it, vi } from "vitest";

import { normalizedMenuName, sourceNames } from "@/server/authoring/recipe-source-names";
import {
  getActiveIngredientCatalogVersion,
  hasStaticRecipeIngredients,
  STATIC_INGREDIENT_CATALOG_VERSION,
  STATIC_INGREDIENT_CATALOG_V2_VERSION,
  staticIngredientCatalog,
  staticIngredientCatalogForVersion,
  staticIngredientForKey,
} from "@/server/authoring/static-ingredient-catalog";
import { staticRecipeSources } from "@/server/authoring/static-recipe-sources";
import { composeFoodTagPrompt } from "@/server/generation/food-tag-prompt";

const publicRoot = new URL("../../public/", import.meta.url);
const v2 = staticIngredientCatalogForVersion(STATIC_INGREDIENT_CATALOG_V2_VERSION);

it("preserves the v1 catalog and serves the 120 reviewed v2 definitions", () => {
  expect(staticIngredientCatalogForVersion(STATIC_INGREDIENT_CATALOG_VERSION)).toBe(staticIngredientCatalog);
  for (const catalog of [staticIngredientCatalog, v2]) {
    expect(catalog).toHaveLength(120);
    for (const field of ["id", "key", "label", "nameEn", "iconUrl"] as const) {
      expect(new Set(catalog.map((ingredient) => ingredient[field])).size, field).toBe(120);
    }
  }
  const legacyDefinitions = staticIngredientCatalog.map(({ id, key, label, nameEn, iconUrl }) =>
    [id, key, label, nameEn, iconUrl]);
  const retainedDefinitions = v2.filter(({ id }) => id <= 123).map(({ id, key, label, nameEn }) => [id, key, label, nameEn]);
  // Freeze the original v1 manifest and the retained fields from the first v2 review.
  expect(createHash("sha256").update(JSON.stringify(legacyDefinitions)).digest("hex"))
    .toBe("6cf137a2234b7b15ee7b52ac923e6531818fcadca81d60fa537a7c6cd9f9fb8a");
  expect(createHash("sha256").update(JSON.stringify(retainedDefinitions)).digest("hex"))
    .toBe("523b9668634378c6a7e2d8555fa6f18262c22d96ac4ae0e6249a6160f0b9f9a9");

  const addedIngredients = [
    [124, "pork", "돼지고기", "pork", "fddac6830a7edbcf5f54693d.webp"],
    [125, "egg", "계란", "egg", "1abf1fb4afbbb5129d3e1e0b.webp"],
    [126, "tomato", "토마토", "tomato", "ea9ada177207e95363f1e3b5.webp"],
    [127, "squid", "오징어", "squid", "076a6de8738786b11946b119.webp"],
    [128, "dumpling", "만두", "dumpling", "40c2ab359d348ae306a21266.webp"],
    [129, "cilantro", "고수", "cilantro", "8278be3a3eac3036d787bc81.webp"],
    [130, "nori", "김", "nori", "e82dbe2a321671e97f417337.webp"],
    [131, "daikon_radish", "무", "daikon radish", "7f476bf3739d4ae72bb13597.webp"],
    [132, "peanut", "땅콩", "peanut", "18eea2b54f28b06f68cd001f.webp"],
    [133, "green_peas", "완두콩", "green peas", "aee6c06a8671a42bf682e954.webp"],
    [134, "celery", "셀러리", "celery", "a21356546fb3f8e5c721f9b2.webp"],
    [135, "kabocha_squash", "단호박", "kabocha squash", "b85838e1e5f9f10811f44ad9.webp"],
  ] as const;
  for (const [id, key, label, nameEn, icon] of addedIngredients) {
    expect(staticIngredientForKey(key)).toBeUndefined();
    expect(staticIngredientForKey(key, STATIC_INGREDIENT_CATALOG_V2_VERSION))
      .toEqual({ id, key, label, nameEn, iconUrl: `/foodle-art/ingredients/${icon}` });
  }

  const dedicatedIcons: Record<string, string> = {
    beef: "c21b6917dcbe70630d8d8bfa.webp",
    flat_rice_noodles: "62402a9e08651c9b086df33d.webp",
    mung_bean_sprouts: "f086711368ffcceabb9e20bf.webp",
    parmesan_cheese: "aa37bc049eb6ebfe9138bc5f.webp",
  };
  for (const { key, id, iconUrl } of v2.filter(({ id }) => id <= 123)) {
    const old = staticIngredientForKey(key);
    if (old) expect(id, key).toBe(old.id);
    const filename = dedicatedIcons[key];
    expect(iconUrl, key).toBe(filename ? `/foodle-art/ingredients/${filename}` : old?.iconUrl);
  }
  expect(staticIngredientForKey("pork_belly")).toMatchObject({ id: 1, label: "삼겹살", nameEn: "pork belly" });
  expect(staticIngredientForKey("soft_boiled_egg")).toMatchObject({
    id: 73, label: "반숙 삶은 계란", nameEn: "soft boiled egg",
  });
  expect(staticIngredientForKey("udon_noodles")).toMatchObject({ id: 90, label: "우동면", nameEn: "udon noodles" });
  expect(staticIngredientForKey("honeycomb")).toMatchObject({ id: 120, label: "꿀벌집", nameEn: "honeycomb" });
  expect(staticIngredientForKey("egg")).toBeUndefined();
  expect(staticIngredientForKey("hard_boiled_egg")).toBeUndefined();
  for (const key of [
    "beef_steak", "kimbap", "rice_ball",
    "pork_belly", "braised_pigs_trotters", "chashu_pork", "raw_egg_yolk", "fried_egg", "soft_boiled_egg",
    "cherry_tomato", "sliced_tomato", "squid_ring", "whole_squid", "boiled_dumpling", "fried_dumpling",
  ]) {
    expect(staticIngredientForKey(key)).toBeDefined();
    expect(staticIngredientForKey(key, STATIC_INGREDIENT_CATALOG_V2_VERSION)).toBeUndefined();
  }
  expect(staticIngredientForKey("beef")).toBeUndefined();
  expect(staticIngredientForKey("beef", STATIC_INGREDIENT_CATALOG_V2_VERSION))
    .toMatchObject({ id: 121, label: "소고기", nameEn: "beef" });
  expect(staticIngredientForKey("honeycomb", STATIC_INGREDIENT_CATALOG_V2_VERSION))
    .toMatchObject({ id: 120, label: "벌집꿀", nameEn: "comb honey" });
});

it("validates active configuration independently of legacy lookups", () => {
  const envName = "FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION";
  try {
    vi.stubEnv(envName, undefined);
    expect(getActiveIngredientCatalogVersion()).toBe(STATIC_INGREDIENT_CATALOG_VERSION);
    vi.stubEnv(envName, STATIC_INGREDIENT_CATALOG_V2_VERSION);
    expect(getActiveIngredientCatalogVersion()).toBe(STATIC_INGREDIENT_CATALOG_V2_VERSION);
    expect(staticIngredientForKey("beef_steak")).toBeDefined();
    expect(staticIngredientForKey("beef")).toBeUndefined();
    vi.stubEnv(envName, STATIC_INGREDIENT_CATALOG_VERSION);
    expect(getActiveIngredientCatalogVersion()).toBe(STATIC_INGREDIENT_CATALOG_VERSION);
    for (const version of ["", "static-ingredients-v3", "__proto__"]) {
      vi.stubEnv(envName, version);
      expect(getActiveIngredientCatalogVersion).toThrow(envName);
      expect(() => staticIngredientCatalogForVersion(version)).toThrow("Unsupported ingredient catalog version");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it("preserves the bytes of the v1 ingredient icons", () => {
  const legacyAssets = createHash("sha256");
  for (const { iconUrl } of staticIngredientCatalog) {
    const bytes = readFileSync(new URL(iconUrl.slice(1), publicRoot));
    legacyAssets.update(iconUrl).update(createHash("sha256").update(bytes).digest());
  }
  expect(legacyAssets.digest("hex")).toBe("fbfb5a6f584a033990f2f3396816c073b67091cc0caa5854949c7793d8d8deb6");
});

it("serves the union of both catalogs as distinct opaque WebP files with alpha", () => {
  const iconUrls = new Set([...staticIngredientCatalog, ...v2].map(({ iconUrl }) => iconUrl));
  expect(iconUrls.size).toBe(133);
  const actualFiles = readdirSync(new URL("foodle-art/ingredients/", publicRoot)).sort();
  expect(actualFiles).toEqual([...iconUrls].map((url) => url.split("/").at(-1)).sort());

  for (const iconUrl of iconUrls) {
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
  expect(sourceNames(tteokbokki)).toEqual(["떡볶이", "Tteokbokki"]);
});
