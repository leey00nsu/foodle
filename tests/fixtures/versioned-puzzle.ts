import { randomUUID } from "node:crypto";

import { fixtureGenerationOutput } from "../../scripts/seed-data";
import { dailyPuzzles } from "@/server/db/schema";

// Saved inputs and expected public labels, icons, and cache keys are independent of the catalog and prompt builders.
const revisions = {
  v1: {
    version: null,
    offset: 0,
    pork: ["pork_belly", "삼겹살", "pork belly", "c35eb82e9caab1c64a71913e"],
    candidates: [
      ["green_onion", "대파", "green onion", "3293c39c4b5fe30c9ed795ba"],
      ["korean_blood_sausage", "순대", "Korean blood sausage", "765c2e6f8914bf57ffb00aa9"],
      ["cherry_tomato", "방울토마토", "cherry tomato", "ea9ada177207e95363f1e3b5"],
      ["beef_steak", "소고기 스테이크", "beef steak", "33bdacc01677baaade0b8b41"],
      ["pork_cutlet", "돈까스", "pork cutlet", "daf1f29285436bec030bcf0b"],
    ],
    correctKey: "5e58c8d13400b1652ea7822a7c380da136ffb120718daf7675e3b9a69e9d0827",
    wrongKey: "6376a1428e1dea2d3c77e9b115b917e6c1627eeeb7bf6cd7dd8f88acfb8a17b3",
  },
  v2: {
    version: "static-ingredients-v2",
    offset: 1,
    pork: ["pork", "돼지고기", "pork", "fddac6830a7edbcf5f54693d"],
    candidates: [
      ["green_onion", "대파", "large green onion", "3293c39c4b5fe30c9ed795ba"],
      ["mung_bean_sprouts", "숙주", "mung bean sprouts", "f086711368ffcceabb9e20bf"],
      ["tomato", "토마토", "tomato", "ea9ada177207e95363f1e3b5"],
      ["flat_rice_noodles", "납작 쌀국수면", "flat rice noodles", "62402a9e08651c9b086df33d"],
      ["pork_cutlet", "돈가스", "breaded pork cutlet", "daf1f29285436bec030bcf0b"],
    ],
    correctKey: "750d6b256169464e9ffa14b582ea23ae501f37902a1bbde7878810a1305021d0",
    wrongKey: "148395f466a17047919ad0f49318084cac700139c36479a99f8f9d617d9bcbc1",
  },
} as const;

const common = [
  ["carrot", "당근", "carrot", "e7bb31b04026f3f377fc0f99"],
  ["spinach", "시금치", "spinach", "a16c80fa7cff9ded7cf3dfdf"],
  ["onion", "양파", "onion", "75f0a9731778d33163192728"],
  ["cucumber", "오이", "cucumber", "fae073c4b2c0762af39cca8a"],
  ["broccoli", "브로콜리", "broccoli", "829a287576f4924a454a1df2"],
  ["pepperoni", "페퍼로니", "pepperoni", "8954e7db61492186251d130b"],
] as const;

export function versionedPuzzle(revision: keyof typeof revisions, puzzleDate: string, targetImageUrl: string) {
  const { version, offset, candidates, correctKey, wrongKey, pork } = revisions[revision];
  const slotId = "ingredients";
  const slotLabel = "재료";
  const title = "저장된 요리";
  const ingredients = [...candidates, ...common, pork].map(([key, label, labelEn, icon], index) => ({
    id: randomUUID(), optionId: `option-${index + offset}`, key, label, labelEn,
    iconUrl: `/foodle-art/ingredients/${icon}.webp`,
  }));
  const answers = ingredients.slice(0, 3);
  const puzzle = {
    puzzleDate, status: "published", targetImageUrl,
    menuName: "재료 검증 요리", menuNameEn: "Catalog Test Dish", internalMenuName: "private-menu-fixture",
    ingredientCatalogVersion: version,
    blueprintVersion: "daily-blueprint-v1",
    blueprint: {
      ...(version && { ingredientCatalogVersion: version }),
      puzzleDate, sourceId: "private-source-fixture", dishNameKo: title,
      basePromptEn: "private base prompt", scenePromptEn: "private scene prompt", baseIngredientKeys: [],
      correctKeys: answers.map(({ key }) => key),
      ingredients: ingredients.map(({ key }) => ({ canonicalKey: key, dishPromptEn: `private prompt for ${key}` })),
    },
    publicData: {
      slots: [{ id: slotId, label: slotLabel, options: ingredients.map(({ optionId, label }) => ({ id: optionId, label })) }],
      ingredientPool: [...ingredients].reverse().map(({ id, optionId }) => ({ id, slotId, optionId })),
      ingredientIcons: Object.fromEntries(ingredients.map(({ id, iconUrl }) => [id, iconUrl])),
    },
    answerRecipe: {
      title, slots: answers.map(({ optionId, label }) => ({ slotId, optionId, slotLabel, optionLabel: label })),
    },
    generationSeed: 20261208, generationPrompt: "private generation prompt", generationModelId: "fixture-model",
    imageMode: "precomputed-combinations-v1", generationOutput: fixtureGenerationOutput,
  } satisfies typeof dailyPuzzles.$inferInsert;
  return { puzzle, ingredients, answers, correctKey, wrongKey };
}
