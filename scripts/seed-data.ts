import { eq, sql } from "drizzle-orm";

import { FIXTURE_TARGET_IMAGE_PATH } from "@/server/play/fixture-image";
import { lockMenuPlanningDate } from "@/server/authoring/menu-planning";
import { getPuzzleReview } from "@/server/authoring/puzzle-review-state";
import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzles } from "@/server/db/schema";
import { composeFoodTagPrompt } from "@/server/generation/food-tag-prompt";
import {
  DEFAULT_IMAGE_OUTPUT,
  DEFAULT_LEESFIELD_MODEL,
  type OptionPrompts,
} from "@/server/generation/image-profile";

export const fixtureGenerationOutput = DEFAULT_IMAGE_OUTPUT;
export const fixtureOptionPrompts: OptionPrompts = {
  base: {
    rice: "steamed white rice",
    noodle: "thin wheat noodles",
    bread: "crusty bread",
    potato: "boiled potatoes",
    tofu: "firm tofu cubes",
  },
  protein: {
    beef: "sliced beef",
    chicken: "grilled chicken",
    pork: "sliced pork",
    shrimp: "cooked shrimp",
    mushroom: "roasted mushrooms",
  },
  vegetable: {
    spinach: "blanched spinach",
    carrot: "julienned carrots",
    zucchini: "sliced zucchini",
    "bean-sprout": "bean sprouts",
    cucumber: "sliced cucumber",
  },
  sauce: {
    gochujang: "red gochujang sauce",
    "soy-sauce": "dark soy sauce",
    doenjang: "fermented soybean paste",
    "chili-oil": "red chili oil",
    "sesame-salt": "toasted sesame salt",
  },
  topping: {
    egg: "a fried egg",
    cheese: "shredded cheese",
    nori: "shredded nori",
    scallion: "sliced scallions",
    nut: "chopped nuts",
  },
};

export const fixturePublicData = {
  slots: [
    {
      id: "base",
      label: "밥과 면",
      options: [
        { id: "rice", label: "흰밥" },
        { id: "noodle", label: "소면" },
        { id: "bread", label: "빵" },
        { id: "potato", label: "감자" },
        { id: "tofu", label: "두부" },
      ],
    },
    {
      id: "protein",
      label: "주재료",
      options: [
        { id: "beef", label: "소고기" },
        { id: "chicken", label: "닭고기" },
        { id: "pork", label: "돼지고기" },
        { id: "shrimp", label: "새우" },
        { id: "mushroom", label: "버섯" },
      ],
    },
    {
      id: "vegetable",
      label: "채소",
      options: [
        { id: "spinach", label: "시금치" },
        { id: "carrot", label: "당근" },
        { id: "zucchini", label: "애호박" },
        { id: "bean-sprout", label: "콩나물" },
        { id: "cucumber", label: "오이" },
      ],
    },
    {
      id: "sauce",
      label: "양념",
      options: [
        { id: "gochujang", label: "고추장" },
        { id: "soy-sauce", label: "간장" },
        { id: "doenjang", label: "된장" },
        { id: "chili-oil", label: "고추기름" },
        { id: "sesame-salt", label: "깨소금" },
      ],
    },
    {
      id: "topping",
      label: "고명",
      options: [
        { id: "egg", label: "달걀" },
        { id: "cheese", label: "치즈" },
        { id: "nori", label: "김" },
        { id: "scallion", label: "쪽파" },
        { id: "nut", label: "견과류" },
      ],
    },
  ],
};

export const fixtureRecipe = {
  title: "소고기 비빔밥",
  slots: [
    { slotId: "base", slotLabel: "밥과 면", optionId: "rice", optionLabel: "흰밥" },
    {
      slotId: "protein",
      slotLabel: "주재료",
      optionId: "beef",
      optionLabel: "소고기",
    },
    {
      slotId: "vegetable",
      slotLabel: "채소",
      optionId: "spinach",
      optionLabel: "시금치",
    },
    {
      slotId: "sauce",
      slotLabel: "양념",
      optionId: "gochujang",
      optionLabel: "고추장",
    },
    { slotId: "topping", slotLabel: "고명", optionId: "egg", optionLabel: "달걀" },
  ],
};

export async function seedDailyPuzzle(database: FoodleDatabase, puzzleDate: string) {
  const generationPrompt = composeFoodTagPrompt(fixturePublicData.slots, fixtureRecipe.slots, fixtureOptionPrompts);
  if (!generationPrompt) throw new Error("검수 문제의 정답 음식 태그를 확인해 주세요.");

  return database.transaction(async (tx) => {
    await lockMenuPlanningDate(tx, puzzleDate);
    const { rows: [schema] } = await tx.execute<{ hasReviews: boolean }>(
      sql`select to_regclass('daily_puzzle_reviews') is not null as "hasReviews"`,
    );
    if (schema.hasReviews && (await getPuzzleReview(tx, puzzleDate))?.held) throw new Error("review_held");

    const inserted = await tx
      .insert(dailyPuzzles)
      .values({
        puzzleDate,
        status: "published",
        targetImageUrl: FIXTURE_TARGET_IMAGE_PATH,
        publicData: fixturePublicData,
        answerRecipe: fixtureRecipe,
        internalMenuName: "fixture-beef-bibimbap",
        menuName: fixtureRecipe.title,
        menuNameEn: "Beef Bibimbap",
        generationPrompt,
        generationModel: process.env.LEESFIELD_MODEL?.trim() || DEFAULT_LEESFIELD_MODEL,
        generationOutput: fixtureGenerationOutput,
        optionPrompts: fixtureOptionPrompts,
        generationSeed: 20261128,
      })
      .onConflictDoNothing({ target: dailyPuzzles.puzzleDate })
      .returning({ id: dailyPuzzles.id });

    const puzzle = await tx.query.dailyPuzzles.findFirst({
      where: eq(dailyPuzzles.puzzleDate, puzzleDate),
    });

    if (!puzzle) {
      throw new Error("검수 문제를 확인할 수 없습니다.");
    }

    return { id: puzzle.id, inserted: inserted.length === 1 };
  });
}
