import { createHash, randomUUID } from "node:crypto";

import type { FoodleDatabase } from "@/server/db/client";
import { dailyPuzzleAuthoring, dailyPuzzleCombinationImages, dailyPuzzles, imageCache } from "@/server/db/schema";
import { DAILY_IMAGE_OUTPUT, getLeesfieldAssetHost } from "@/server/generation/image-profile";

import { versionedPuzzle } from "./versioned-puzzle";

export async function seedArchivePuzzle(
  db: FoodleDatabase, date: string, { assetHost = getLeesfieldAssetHost(), complete = true } = {},
) {
  const imageRoot = `https://${assetHost}/generated/archive-fixture-${date}`;
  const targetImageUrl = `${imageRoot}/answer.webp`;
  const { puzzle, ingredients, answers, correctKey, wrongKey } = versionedPuzzle("v2", date, targetImageUrl);
  const readyAt = new Date(`${date}T00:00:00Z`);
  const assets = ingredients.flatMap((first, index) => ingredients.slice(index + 1).flatMap((second, offset) =>
    ingredients.slice(index + offset + 2).map((third) => {
      const key = [first.key, second.key, third.key].sort().join("+");
      const comboKey = createHash("sha256").update(JSON.stringify(["daily-blueprint-v1", key])).digest("hex");
      return {
        puzzleDate: date, comboKey, generationId: randomUUID(), startBody: "{}",
        providerRequestId: `fixture-${comboKey}`, readyAt,
        imageUrl: comboKey === correctKey ? targetImageUrl : `${imageRoot}/${comboKey}.webp`,
      };
    }),
  ));
  const saved = await db.transaction(async (tx) => {
    const [row] = await tx.insert(dailyPuzzles).values({ ...puzzle, generationOutput: DAILY_IMAGE_OUTPUT })
      .returning({ puzzleId: dailyPuzzles.id });
    const { puzzleId } = row;
    await tx.insert(dailyPuzzleAuthoring).values({
      puzzleDate: date, puzzleId, status: "published", openaiModel: "fixture", generationModel: "fixture",
      generationSeed: puzzle.generationSeed, generationOutput: DAILY_IMAGE_OUTPUT, deadlineAt: readyAt,
      startBody: "{}", providerRequestId: `fixture-${correctKey}`, adminPublishedAt: readyAt,
      recipe: { publicData: puzzle.publicData, answerRecipe: puzzle.answerRecipe,
        optionPrompts: {}, generationPrompt: puzzle.generationPrompt },
    });
    await tx.insert(dailyPuzzleCombinationImages).values(assets);
    await tx.insert(imageCache).values(assets.filter(({ comboKey }) => complete || comboKey !== wrongKey).map(
      ({ comboKey, generationId, imageUrl, providerRequestId }) => ({
        puzzleId, comboKey, generationId, imageUrl, providerRequestId, status: "ready" as const,
        deadlineAt: readyAt, nextCheckAt: readyAt,
      }),
    ));
    return row;
  });
  const select = ({ id }: { id: string }) => ({ slotId: id, optionId: id });
  return {
    ...saved, date, imageRoot, targetImageUrl, ingredients, correctKey, wrongKey,
    correct: answers.map(select),
    wrong: ingredients.slice(0, 2).concat(ingredients[3]).map(select),
    wrongImageUrl: `${imageRoot}/${wrongKey}.webp`,
  };
}
