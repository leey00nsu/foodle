import { z } from "zod";

import { MENU_NAME_MAX_LENGTH } from "@/entities/puzzle/model/menu-calendar";
import { INGREDIENT_CANDIDATE_COUNT, INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import {
  BLUEPRINT_BASE_PROMPT_MAX_LENGTH, BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH, BLUEPRINT_SCENE_PROMPT_MAX_LENGTH, type DailyPuzzleBlueprint,
} from "@/entities/puzzle/model/blueprint";
import type { PuzzlePublicData } from "@/entities/puzzle/model/contracts";
import { buildIngredientPool } from "@/server/ingredient-pool";

import { blueprintIngredientMentions } from "./blueprint-ingredient-mentions";
import type { DailyBlueprintSource } from "./blueprint-recipe-sources";
import { authoringDateSchema, type AuthoredRecipe } from "./recipe-contract";
import { staticIngredientCatalog, staticIngredientForKey, staticIngredientIcons } from "./static-ingredient-catalog";

export const DAILY_PUZZLE_BLUEPRINT_VERSION = "daily-blueprint-v1";

const BLUEPRINT_SLOT_ID = "ingredients";
const BLUEPRINT_SLOT_LABEL = "재료";
const BLUEPRINT_OPTION_ID_PREFIX = "option-";
const BLUEPRINT_OPTION_NUMBER_START = 1;
const SAVED_BLUEPRINT_OPTION_OFFSETS = [0, BLUEPRINT_OPTION_NUMBER_START];

const catalogKey = z.enum(staticIngredientCatalog.map(({ key }) => key));

export function dailyPuzzleBlueprintSchema(date: string, sourceIds: readonly string[]) {
  return z.strictObject({
    puzzleDate: z.enum([date]),
    sourceId: z.enum(sourceIds),
    dishNameKo: z.string().min(1).max(MENU_NAME_MAX_LENGTH),
    basePromptEn: z.string().min(1).max(BLUEPRINT_BASE_PROMPT_MAX_LENGTH),
    baseIngredientKeys: z.array(catalogKey).max(staticIngredientCatalog.length),
    scenePromptEn: z.string().min(1).max(BLUEPRINT_SCENE_PROMPT_MAX_LENGTH),
    correctKeys: z.array(catalogKey).length(INGREDIENT_SELECTION_COUNT),
    ingredients: z.array(z.strictObject({
      canonicalKey: catalogKey,
      dishPromptEn: z.string().min(1).max(BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH),
    })).length(INGREDIENT_CANDIDATE_COUNT),
  });
}

type BlueprintField = keyof DailyPuzzleBlueprint;
type DailyBlueprintFieldPath =
  | readonly [BlueprintField]
  | readonly ["baseIngredientKeys" | "correctKeys" | "ingredients", number]
  | readonly ["ingredients", number, keyof DailyPuzzleBlueprint["ingredients"][number]];

type BlueprintSchemaCode = "invalid_date" | "no_menu_candidates" | "invalid_type" | "invalid_value" |
  "too_small" | "too_big" | "unrecognized_keys" | "invalid_shape";
type BlueprintContentCode = "menu_name_mismatch" | "duplicate_ingredient" | "duplicate_correct_key" |
  "duplicate_base_key" | "correct_key_not_candidate" | "correct_key_not_grounded" | "base_key_is_candidate" |
  "non_english_text" | "scene_in_food_prompt" | "scene_missing" | "food_in_scene" | "candidate_in_base" |
  "base_keys_mismatch" | "ingredient_not_named" | "other_ingredient_in_prompt";
export type BlueprintDecodeCode = "response_json" | "response_envelope" | "message_content" |
  "missing_output_text" | "multiple_output_texts" | "empty_output_text" | "output_json";

export type DailyBlueprintDiagnostic =
  | { stage: "decode"; code: BlueprintDecodeCode; fieldPath?: never }
  | { stage: "schema"; code: BlueprintSchemaCode; fieldPath?: DailyBlueprintFieldPath }
  | { stage: "content"; code: BlueprintContentCode; fieldPath: DailyBlueprintFieldPath };

type BlueprintValidation =
  | { success: true; blueprint: DailyPuzzleBlueprint }
  | { success: false; diagnostic: Exclude<DailyBlueprintDiagnostic, { stage: "decode" }> };

const blueprintFields = {
  puzzleDate: true, sourceId: true, dishNameKo: true, basePromptEn: true, baseIngredientKeys: true,
  scenePromptEn: true, correctKeys: true, ingredients: true,
} satisfies Record<BlueprintField, true>;

function schemaFieldPath(path: readonly PropertyKey[]): DailyBlueprintFieldPath | undefined {
  const [field, index, property] = path;
  if (typeof field !== "string" || !Object.hasOwn(blueprintFields, field)) return undefined;
  if (path.length === 1) return [field as BlueprintField];
  if (typeof index !== "number") return undefined;
  if (path.length === 2 && (field === "baseIngredientKeys" || field === "correctKeys" || field === "ingredients")) {
    return [field, index];
  }
  if (path.length === 3 && field === "ingredients" && (property === "canonicalKey" || property === "dishPromptEn")) {
    return [field, index, property];
  }
}

function schemaFailure(code: BlueprintSchemaCode, fieldPath?: DailyBlueprintFieldPath): BlueprintValidation {
  return { success: false, diagnostic: { stage: "schema", code, ...(fieldPath && { fieldPath }) } };
}

function contentFailure(code: BlueprintContentCode, fieldPath: DailyBlueprintFieldPath): BlueprintValidation {
  return { success: false, diagnostic: { stage: "content", code, fieldPath } };
}

const englishText = /^[a-z0-9 \t.,!?:;()'"–—’“”°%+&/-]+$/i;
const sceneTerms = [
  /\b(?:cameras?|shots?|photos?|photograph(?:y|ic)?|lenses?|close up|overhead|top down|flat lay|bokeh|depth of field|(?:soft|sharp|selective) focus)\b/i,
  /\b(?:lighting|light from|daylight|sunlight|(?:window|studio|soft|diffuse[ds]?|neutral|even|warm|cool|bright|dim) light)\b/i,
  /\b(?:backgrounds?|backdrops?|tabletops?|(?:wooden|marble|stone) table|bowls?|plates?|platters?|dishware)\b/i,
  /\b(?:glass|ceramic|earthenware|wooden|stoneware|metal|serving) (?:glasses?|pots?|dishes|trays?|cups?)\b/i,
];
const sceneFoodTerms = /\b(?:batter|broth|dough|gravy|pasta|noodles?|rice|sauce|porridge|cereal|sponge cake|cornflakes?|peas|roast pork)\b/i;

function isEnglishText(value: string) {
  return englishText.test(value) && /[a-z]/i.test(value);
}

function containsScene(value: string) {
  const text = value.replace(/[-–—]/g, " ");
  return sceneTerms.some((pattern) => pattern.test(text));
}

function duplicateIndex(keys: readonly string[]) {
  const seen = new Set<string>();
  for (const [index, key] of keys.entries()) {
    if (seen.has(key)) return index;
    seen.add(key);
  }
  return -1;
}

export function diagnoseDailyPuzzleBlueprint(
  payload: unknown, date: string, sources: readonly DailyBlueprintSource[],
): BlueprintValidation {
  if (!sources.length) return schemaFailure("no_menu_candidates", ["sourceId"]);
  if (!authoringDateSchema.safeParse(date).success) return schemaFailure("invalid_date", ["puzzleDate"]);
  const parsed = dailyPuzzleBlueprintSchema(date, sources.map(({ id }) => id)).safeParse(payload);
  if (!parsed.success) {
    const { code, path } = parsed.error.issues[0];
    const fieldPath = schemaFieldPath(path);
    switch (code) {
      case "invalid_type":
      case "invalid_value":
      case "too_small":
      case "too_big":
      case "unrecognized_keys":
        return schemaFailure(code, fieldPath);
      default:
        return schemaFailure("invalid_shape", fieldPath);
    }
  }
  const blueprint = parsed.data;
  const source = sources.find(({ id }) => id === blueprint.sourceId)!;
  if (blueprint.dishNameKo !== source.menuName) return contentFailure("menu_name_mismatch", ["dishNameKo"]);

  const { ingredients, correctKeys, baseIngredientKeys, basePromptEn, scenePromptEn } = blueprint;
  const ingredientKeys = ingredients.map(({ canonicalKey }) => canonicalKey);
  const duplicateIngredient = duplicateIndex(ingredientKeys);
  if (duplicateIngredient >= 0) return contentFailure("duplicate_ingredient", ["ingredients", duplicateIngredient, "canonicalKey"]);
  const duplicateCorrect = duplicateIndex(correctKeys);
  if (duplicateCorrect >= 0) return contentFailure("duplicate_correct_key", ["correctKeys", duplicateCorrect]);
  const duplicateBase = duplicateIndex(baseIngredientKeys);
  if (duplicateBase >= 0) return contentFailure("duplicate_base_key", ["baseIngredientKeys", duplicateBase]);

  const candidates = new Set(ingredientKeys);
  const groundedKeys = "ingredientEvidence" in source
    ? new Set(source.ingredientEvidence.map(({ canonicalKey }) => canonicalKey)) : undefined;
  for (const [index, key] of correctKeys.entries()) {
    if (!candidates.has(key)) return contentFailure("correct_key_not_candidate", ["correctKeys", index]);
    if (groundedKeys && !groundedKeys.has(key)) return contentFailure("correct_key_not_grounded", ["correctKeys", index]);
  }
  const baseCandidate = baseIngredientKeys.findIndex((key) => candidates.has(key));
  if (baseCandidate >= 0) return contentFailure("base_key_is_candidate", ["baseIngredientKeys", baseCandidate]);

  if (!isEnglishText(basePromptEn)) return contentFailure("non_english_text", ["basePromptEn"]);
  if (containsScene(basePromptEn)) return contentFailure("scene_in_food_prompt", ["basePromptEn"]);
  if (!isEnglishText(scenePromptEn)) return contentFailure("non_english_text", ["scenePromptEn"]);
  if (!containsScene(scenePromptEn)) return contentFailure("scene_missing", ["scenePromptEn"]);
  if (sceneFoodTerms.test(scenePromptEn) || blueprintIngredientMentions(scenePromptEn).length > 0) {
    return contentFailure("food_in_scene", ["scenePromptEn"]);
  }

  const baseMentions = blueprintIngredientMentions(basePromptEn);
  if (baseMentions.some(({ keys }) => keys.some((key) => candidates.has(key)))) {
    return contentFailure("candidate_in_base", ["basePromptEn"]);
  }
  const namedBaseKeys = new Set(baseMentions.flatMap(({ kind, keys }) => kind === "catalog" ? keys : []));
  const unnamedBase = baseIngredientKeys.findIndex((key) => !namedBaseKeys.has(key));
  if (unnamedBase >= 0) return contentFailure("base_keys_mismatch", ["baseIngredientKeys", unnamedBase]);
  if (namedBaseKeys.size !== baseIngredientKeys.length) return contentFailure("base_keys_mismatch", ["baseIngredientKeys"]);

  for (const [index, { canonicalKey, dishPromptEn }] of ingredients.entries()) {
    const fieldPath = ["ingredients", index, "dishPromptEn"] as const;
    if (!isEnglishText(dishPromptEn)) return contentFailure("non_english_text", fieldPath);
    if (containsScene(dishPromptEn)) return contentFailure("scene_in_food_prompt", fieldPath);
    const mentions = blueprintIngredientMentions(dishPromptEn);
    if (mentions.some(({ kind, keys }) => kind === "outside" ||
        (kind === "catalog" ? keys[0] !== canonicalKey : !keys.includes(canonicalKey)))) {
      return contentFailure("other_ingredient_in_prompt", fieldPath);
    }
    if (!mentions.some(({ kind, keys }) => kind === "catalog" && keys.includes(canonicalKey))) {
      return contentFailure("ingredient_not_named", fieldPath);
    }
  }
  return { success: true, blueprint };
}

export function validateDailyPuzzleBlueprint(
  payload: unknown, date: string, sources: readonly DailyBlueprintSource[],
): DailyPuzzleBlueprint | undefined {
  const result = diagnoseDailyPuzzleBlueprint(payload, date, sources);
  return result.success ? result.blueprint : undefined;
}

export function blueprintOptionKeys(blueprint: DailyPuzzleBlueprint, { slots }: PuzzlePublicData) {
  const [slot] = slots;
  if (slots.length !== 1 || !slot.id || slot.label !== BLUEPRINT_SLOT_LABEL ||
      slot.options.length !== INGREDIENT_CANDIDATE_COUNT ||
      !Array.isArray(blueprint.ingredients) || blueprint.ingredients.length !== INGREDIENT_CANDIDATE_COUNT) {
    return undefined;
  }
  const ids = slot.options.map(({ id }) => id);
  const canonicalKeys = blueprint.ingredients.map(({ canonicalKey }) => canonicalKey);
  // Early reservations used positional IDs. Keep the saved option IDs and verify their catalog mapping.
  const matchesIds = ids.every((id, index) => id === canonicalKeys[index]) ||
    SAVED_BLUEPRINT_OPTION_OFFSETS.some((offset) => ids.every((id, index) => id === `${BLUEPRINT_OPTION_ID_PREFIX}${index + offset}`));
  if (!matchesIds || new Set(ids).size !== INGREDIENT_CANDIDATE_COUNT ||
      slot.options.some(({ label }, index) => label !== staticIngredientForKey(canonicalKeys[index])?.label)) {
    return undefined;
  }
  return new Map(ids.map((id, index) => [id, canonicalKeys[index]]));
}

export function buildBlueprintRecipe(
  blueprint: DailyPuzzleBlueprint, storedData?: PuzzlePublicData,
): AuthoredRecipe | undefined {
  const slots = storedData?.slots ?? [{
    id: BLUEPRINT_SLOT_ID,
    label: BLUEPRINT_SLOT_LABEL,
    options: blueprint.ingredients.map(({ canonicalKey }, index) => ({
      id: `${BLUEPRINT_OPTION_ID_PREFIX}${index + BLUEPRINT_OPTION_NUMBER_START}`, label: staticIngredientForKey(canonicalKey)?.label ?? "",
    })),
  }];
  const optionKeys = blueprintOptionKeys(blueprint, { slots });
  if (!optionKeys) return undefined;

  const [{ id: slotId, label: slotLabel, options }] = slots;
  const answerByKey = new Map<string, AuthoredRecipe["answerRecipe"]["slots"][number]>();
  for (const { id: optionId, label: optionLabel } of options) {
    answerByKey.set(optionKeys.get(optionId)!, { slotId, slotLabel, optionId, optionLabel });
  }
  const ingredientPool = storedData ? storedData.ingredientPool : buildIngredientPool({ slots });
  if (!ingredientPool || ingredientPool.length !== INGREDIENT_CANDIDATE_COUNT ||
      new Set(ingredientPool.map(({ optionId }) => optionId)).size !== INGREDIENT_CANDIDATE_COUNT ||
      ingredientPool.some((entry) => entry.slotId !== slotId || !optionKeys.has(entry.optionId))) return undefined;
  const answerSlots = [];
  for (const key of blueprint.correctKeys) {
    const answer = answerByKey.get(key);
    if (!answer) return undefined;
    answerSlots.push(answer);
  }

  const recipe: AuthoredRecipe = {
    publicData: { slots, ingredientPool },
    answerRecipe: { title: blueprint.dishNameKo, slots: answerSlots },
    ingredientKeys: Object.fromEntries(ingredientPool.map(({ id, optionId }) => [id, optionKeys.get(optionId)!])),
    // Blueprint generation consumes its own stored fields.
    optionPrompts: {},
    generationPrompt: "",
  };
  const ingredientIcons = staticIngredientIcons(recipe);
  if (!ingredientIcons) return undefined;
  recipe.publicData.ingredientIcons = ingredientIcons;
  return recipe;
}
