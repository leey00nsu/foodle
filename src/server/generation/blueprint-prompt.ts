import { createHash } from "node:crypto";

import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import { DAILY_PUZZLE_BLUEPRINT_VERSION } from "@/server/authoring/daily-puzzle-blueprint";

export function blueprintImageComboKey(orderedKey: string) {
  return createHash("sha256").update(JSON.stringify([DAILY_PUZZLE_BLUEPRINT_VERSION, orderedKey])).digest("hex");
}

// Answer order defines the role order. Each successive set of three distractors repeats it.
export function blueprintIngredientRoles(blueprint: DailyPuzzleBlueprint) {
  const answers = new Set(blueprint.correctKeys);
  const distractors = blueprint.ingredients.filter(({ canonicalKey }) => !answers.has(canonicalKey));
  return new Map([...blueprint.correctKeys, ...distractors.map(({ canonicalKey }) => canonicalKey)]
    .map((key, index) => [key, index % INGREDIENT_SELECTION_COUNT]));
}

function assignedPositions(blueprint: DailyPuzzleBlueprint, orderedKeys: readonly string[], positions: readonly string[]) {
  const roles = blueprintIngredientRoles(blueprint);
  const occupied = new Set<number>();
  const preferred = orderedKeys.map((key) => {
    const role = roles.get(key)!;
    if (occupied.has(role)) return undefined;
    occupied.add(role);
    return role;
  });
  // Reserve preferred positions first so a collision never moves a different role.
  const free = positions.filter((_, index) => !occupied.has(index));
  return preferred.map((index) => index === undefined ? free.shift()! : positions[index]);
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

  const positions = blueprint.placementPositionsEn && assignedPositions(blueprint, orderedKeys, blueprint.placementPositionsEn);
  const descriptionsWithPositions = positions
    ? selected.map((description, index) => `At ${positions[index]}: ${description}`)
    : selected;
  const separation = positions
    ? ["Keep the three selected ingredients separately visible in their assigned areas without overlapping or covering one another."]
    : [];

  return {
    key: orderedKeys.join("+"),
    prompt: [blueprint.basePromptEn, ...descriptionsWithPositions, ...separation, blueprint.scenePromptEn].join("\n"),
    ...(positions && { positions }),
  };
}
