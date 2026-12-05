import { createHash } from "node:crypto";

import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import { DAILY_PUZZLE_BLUEPRINT_VERSION } from "@/server/authoring/daily-puzzle-blueprint";

export function blueprintImageComboKey(orderedKey: string) {
  return createHash("sha256").update(JSON.stringify([DAILY_PUZZLE_BLUEPRINT_VERSION, orderedKey])).digest("hex");
}

export function assembleBlueprintPrompt(blueprint: DailyPuzzleBlueprint, canonicalKeys: readonly string[]) {
  if (canonicalKeys.length !== INGREDIENT_SELECTION_COUNT ||
      new Set(canonicalKeys).size !== INGREDIENT_SELECTION_COUNT) return undefined;

  const orderedKeys = [...canonicalKeys].sort();
  const descriptions = new Map(blueprint.ingredients.map(({ canonicalKey, dishPromptEn }) => [
    canonicalKey, dishPromptEn,
  ]));
  const selected = orderedKeys.map((key) => descriptions.get(key));
  if (selected.some((description) => !description)) return undefined;

  return {
    key: orderedKeys.join("+"),
    prompt: [blueprint.basePromptEn, ...selected, blueprint.scenePromptEn].join("\n"),
  };
}
