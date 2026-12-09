import { buildBlueprintRecipe } from "@/server/authoring/daily-puzzle-blueprint";
import {
  combinationCacheMatches, isReadyCombinationImage, loadCombinationImages, planImages,
} from "@/server/authoring/daily-combination-images";
import type { FoodleDatabase } from "@/server/db/client";
import type { DailyPuzzle } from "@/server/db/schema";
import { PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import { resolvePuzzleImageCatalogVersion, resolvePuzzleImagePrompt } from "@/server/play/image-cache";

export async function archiveImagesReady(database: FoodleDatabase, puzzle: DailyPuzzle): Promise<boolean> {
  const { blueprint } = puzzle;
  if (!blueprint || puzzle.imageMode !== PRECOMPUTED_IMAGE_MODE) return false;
  const version = resolvePuzzleImageCatalogVersion(puzzle);
  if (!version || !buildBlueprintRecipe(blueprint, puzzle.publicData, version)) return false;

  const plan = planImages(blueprint);
  if (!plan) return false;
  const { ingredientPool } = puzzle.publicData;
  if (!ingredientPool || new Set(ingredientPool.map(({ id }) => id)).size !== ingredientPool.length) return false;
  const answer = puzzle.answerRecipe.slots.flatMap(({ slotId, optionId }) => {
    const entry = ingredientPool.find((item) => item.slotId === slotId && item.optionId === optionId);
    return entry ? [{ slotId: entry.id, optionId: entry.id }] : [];
  });
  if (resolvePuzzleImagePrompt(puzzle, answer)?.comboKey !== plan.answerKey) return false;

  // Publication seals the batch. Check its stored assets and play cache without revalidating provider requests.
  const rows = await loadCombinationImages(database, puzzle.puzzleDate);
  const ready = rows.filter(isReadyCombinationImage);
  if (rows.length !== plan.prompts.size || ready.length !== rows.length ||
      !ready.every(({ comboKey }) => plan.prompts.has(comboKey)) ||
      new Set(ready.map(({ providerRequestId }) => providerRequestId)).size !== rows.length ||
      new Set(ready.map(({ imageUrl }) => imageUrl)).size !== rows.length) return false;
  const assets = new Map(ready.map((row) => [row.comboKey, row]));
  if (assets.get(plan.answerKey)?.imageUrl !== puzzle.targetImageUrl) return false;

  // The caller holds a share lock on the published puzzle. Cache use counters can change during play.
  return combinationCacheMatches(database, puzzle.id, assets, { lock: false });
}
