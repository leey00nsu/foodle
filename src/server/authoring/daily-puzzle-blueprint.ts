import { z } from "zod";

import { MENU_NAME_MAX_LENGTH } from "@/entities/puzzle/model/menu-calendar";
import { INGREDIENT_CANDIDATE_COUNT, INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import {
  BLUEPRINT_BASE_PROMPT_MAX_LENGTH, BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH, BLUEPRINT_POSITION_MAX_LENGTH,
  BLUEPRINT_SCENE_PROMPT_MAX_LENGTH, type DailyPuzzleBlueprint,
} from "@/entities/puzzle/model/blueprint";
import type { PuzzlePublicData } from "@/entities/puzzle/model/contracts";
import { buildIngredientPool } from "@/server/ingredient-pool";

import { blueprintIngredientEvidenceForCatalog, type DailyBlueprintSource } from "./blueprint-recipe-sources";
import { authoringDateSchema, type AuthoredRecipe } from "./recipe-contract";
import {
  isStaticIngredientCatalogVersion, STATIC_INGREDIENT_CATALOG_VERSION, staticIngredientCatalogForVersion,
  staticIngredientForKey, staticIngredientIcons, type StaticIngredientCatalogVersion,
} from "./static-ingredient-catalog";

export const DAILY_PUZZLE_BLUEPRINT_VERSION = "daily-blueprint-v1";

const BLUEPRINT_SLOT_ID = "ingredients";
const BLUEPRINT_SLOT_LABEL = "재료";
const BLUEPRINT_OPTION_ID_PREFIX = "option-";
const BLUEPRINT_OPTION_NUMBER_START = 1;
const SAVED_BLUEPRINT_OPTION_OFFSETS = [0, BLUEPRINT_OPTION_NUMBER_START];

// JSONB rejects NUL and unpaired UTF-16 surrogates. In Unicode mode valid pairs are single code points.
const unstorablePromptCharacter = /[\x00\uD800-\uDFFF]/u;
const prompt = (maxLength: number) => z.string().min(1).max(maxLength).regex(/\S/)
  .refine((value) => !unstorablePromptCharacter.test(value));
const blueprintPrompts = {
  basePromptEn: prompt(BLUEPRINT_BASE_PROMPT_MAX_LENGTH),
  scenePromptEn: prompt(BLUEPRINT_SCENE_PROMPT_MAX_LENGTH),
};
const position = prompt(BLUEPRINT_POSITION_MAX_LENGTH).refine((value) => !/[\r\n\u2028\u2029]/.test(value));
function distinctPositions(positions: readonly string[]) {
  return new Set(positions.map((value) => value.trim().toLowerCase().replace(/\s+/g, " "))).size === positions.length;
}
const placementPositions = z.tuple([position, position, position]).refine(distinctPositions);

export type BlueprintRequestOptions = { visualQuality?: boolean; placementLayout?: boolean };

function ingredientSchema(version: StaticIngredientCatalogVersion) {
  const keys = staticIngredientCatalogForVersion(version).map(({ key }) => key);
  const catalogKey = z.enum(keys);
  return {
    keys,
    catalogKey,
    blueprintIngredient: z.strictObject({
      canonicalKey: catalogKey,
      dishPromptEn: prompt(BLUEPRINT_INGREDIENT_PROMPT_MAX_LENGTH),
    }),
  };
}

function dailyPuzzleBlueprintSchema(
  date: string, sourceIds: readonly string[], version: StaticIngredientCatalogVersion, placementLayout?: boolean,
) {
  const { keys, catalogKey, blueprintIngredient } = ingredientSchema(version);
  return z.strictObject({
    ingredientCatalogVersion: version === STATIC_INGREDIENT_CATALOG_VERSION ? z.literal(version).optional() : z.literal(version),
    puzzleDate: z.enum([date]),
    sourceId: z.enum(sourceIds),
    dishNameKo: z.string().min(1).max(MENU_NAME_MAX_LENGTH),
    ...blueprintPrompts,
    placementPositionsEn: placementLayout === true ? placementPositions
      : placementLayout === false ? z.never().optional() : placementPositions.optional(),
    baseIngredientKeys: z.array(catalogKey).max(keys.length),
    correctKeys: z.array(catalogKey).length(INGREDIENT_SELECTION_COUNT),
    ingredients: z.array(blueprintIngredient).length(INGREDIENT_CANDIDATE_COUNT),
  });
}

export function dailyBlueprintResponseSchema(
  sources: readonly DailyBlueprintSource[], version: StaticIngredientCatalogVersion = STATIC_INGREDIENT_CATALOG_VERSION,
  placementLayout = false,
) {
  const { blueprintIngredient } = ingredientSchema(version);
  return z.strictObject({
    ...blueprintPrompts,
    ...(placementLayout && {
      placementPositionsEn: z.array(position).length(INGREDIENT_SELECTION_COUNT).refine(distinctPositions),
    }),
    answerIngredients: z.array(blueprintIngredient).length(INGREDIENT_SELECTION_COUNT),
    distractorIngredients: z.array(blueprintIngredient).length(INGREDIENT_CANDIDATE_COUNT - INGREDIENT_SELECTION_COUNT),
    ...(sources.length > 1 ? { sourceId: z.enum(sources.map(({ id }) => id)) } : {}),
  });
}

type IngredientArrayField = "ingredients" | "answerIngredients" | "distractorIngredients";
type BlueprintField = keyof DailyPuzzleBlueprint | "answerIngredients" | "distractorIngredients";
type DailyBlueprintFieldPath =
  | readonly [BlueprintField]
  | readonly ["baseIngredientKeys" | "correctKeys" | "placementPositionsEn" | IngredientArrayField, number]
  | readonly [IngredientArrayField, number, keyof DailyPuzzleBlueprint["ingredients"][number]];

type BlueprintSchemaCode = "invalid_date" | "no_menu_candidates" | "invalid_type" | "invalid_value" |
  "invalid_format" | "too_small" | "too_big" | "unrecognized_keys" | "invalid_shape";
type BlueprintContentCode = "menu_name_mismatch" | "duplicate_ingredient" | "duplicate_correct_key" |
  "duplicate_base_key" | "correct_key_not_candidate" | "correct_key_not_grounded" | "base_key_is_candidate";
// Recovery history can contain diagnostics written by the former prose validator.
type LegacyBlueprintContentCode = "non_english_text" | "scene_in_food_prompt" | "scene_missing" | "food_in_scene" |
  "candidate_in_base" | "base_keys_mismatch" | "ingredient_not_named" | "other_ingredient_in_prompt";
export type BlueprintDecodeCode = "response_json" | "response_envelope" | "message_content" |
  "missing_output_text" | "multiple_output_texts" | "empty_output_text" | "output_json";

export type DailyBlueprintDiagnostic =
  | { stage: "decode"; code: BlueprintDecodeCode; fieldPath?: never }
  | { stage: "schema"; code: BlueprintSchemaCode; fieldPath?: DailyBlueprintFieldPath }
  | { stage: "content"; code: BlueprintContentCode | LegacyBlueprintContentCode; fieldPath: DailyBlueprintFieldPath };

type BlueprintValidation =
  | { success: true; blueprint: DailyPuzzleBlueprint }
  | { success: false; diagnostic: Exclude<DailyBlueprintDiagnostic, { stage: "decode" }> };

const blueprintFields = {
  ingredientCatalogVersion: true,
  puzzleDate: true, sourceId: true, dishNameKo: true, basePromptEn: true, baseIngredientKeys: true,
  scenePromptEn: true, placementPositionsEn: true, correctKeys: true, ingredients: true, answerIngredients: true, distractorIngredients: true,
} satisfies Record<BlueprintField, true>;

function schemaFieldPath(path: readonly PropertyKey[]): DailyBlueprintFieldPath | undefined {
  const [field, index, property] = path;
  if (typeof field !== "string" || !Object.hasOwn(blueprintFields, field)) return undefined;
  if (path.length === 1) return [field as BlueprintField];
  if (typeof index !== "number") return undefined;
  if (field === "ingredients" || field === "answerIngredients" || field === "distractorIngredients") {
    if (path.length === 2) return [field, index];
    if (path.length === 3 && (property === "canonicalKey" || property === "dishPromptEn")) {
      return [field, index, property];
    }
  }
  if (path.length === 2 && (field === "baseIngredientKeys" || field === "correctKeys" || field === "placementPositionsEn")) {
    return [field, index];
  }
}

function schemaFailure(code: BlueprintSchemaCode, fieldPath?: DailyBlueprintFieldPath): BlueprintValidation {
  return { success: false, diagnostic: { stage: "schema", code, ...(fieldPath && { fieldPath }) } };
}

function invalidSchema({ code, path }: z.core.$ZodIssue): BlueprintValidation {
  const fieldPath = schemaFieldPath(path);
  switch (code) {
    case "custom":
      return schemaFailure("invalid_format", fieldPath);
    case "invalid_type":
    case "invalid_value":
    case "invalid_format":
    case "too_small":
    case "too_big":
    case "unrecognized_keys":
      return schemaFailure(code, fieldPath);
    default:
      return schemaFailure("invalid_shape", fieldPath);
  }
}

function contentFailure(code: BlueprintContentCode, fieldPath: DailyBlueprintFieldPath): BlueprintValidation {
  return { success: false, diagnostic: { stage: "content", code, fieldPath } };
}

export function blueprintCorrectionDiagnostic({ stage, code, fieldPath }: DailyBlueprintDiagnostic) {
  if (stage === "decode") return { stage, code };
  // A correction always has a fixed menu and uses the response fields, even for legacy recovery history.
  if (fieldPath && !Object.hasOwn(blueprintPrompts, fieldPath[0]) &&
      fieldPath[0] !== "placementPositionsEn" && fieldPath[0] !== "answerIngredients" &&
      fieldPath[0] !== "distractorIngredients") return undefined;
  if (stage === "schema" && code !== "invalid_date" && code !== "no_menu_candidates") {
    return { stage, code, fieldPath };
  }
  if (stage === "content" && (code === "duplicate_ingredient" || code === "correct_key_not_grounded")) {
    return { stage, code, fieldPath };
  }
}

function duplicateIndex(keys: readonly string[]) {
  const seen = new Set<string>();
  for (const [index, key] of keys.entries()) {
    if (seen.has(key)) return index;
    seen.add(key);
  }
  return -1;
}

function recipeEvidenceKeys(source: DailyBlueprintSource, version: StaticIngredientCatalogVersion) {
  if ("ingredientEvidence" in source) {
    const evidence = blueprintIngredientEvidenceForCatalog(source, version);
    return new Set(evidence.map(({ canonicalKey }) => canonicalKey));
  }
}

export function diagnoseDailyBlueprintResponse(
  payload: unknown, date: string, sources: readonly DailyBlueprintSource[],
  version: StaticIngredientCatalogVersion = STATIC_INGREDIENT_CATALOG_VERSION,
  options?: BlueprintRequestOptions,
): BlueprintValidation {
  if (!sources.length) return schemaFailure("no_menu_candidates", ["sourceId"]);
  if (!authoringDateSchema.safeParse(date).success) return schemaFailure("invalid_date", ["puzzleDate"]);
  const parsed = dailyBlueprintResponseSchema(sources, version, options?.placementLayout).safeParse(payload);
  if (!parsed.success) return invalidSchema(parsed.error.issues[0]);

  const { sourceId, basePromptEn, scenePromptEn, placementPositionsEn, answerIngredients, distractorIngredients } = parsed.data;
  const positions = options?.placementLayout ? placementPositions.parse(placementPositionsEn) : undefined;
  const source = sourceId === undefined ? sources[0] : sources.find(({ id }) => id === sourceId)!;
  const ingredients = [...answerIngredients, ...distractorIngredients];
  const duplicate = duplicateIndex(ingredients.map(({ canonicalKey }) => canonicalKey));
  if (duplicate >= 0) {
    const count = answerIngredients.length;
    const fieldPath = duplicate < count
      ? ["answerIngredients", duplicate, "canonicalKey"] as const
      : ["distractorIngredients", duplicate - count, "canonicalKey"] as const;
    return contentFailure("duplicate_ingredient", fieldPath);
  }
  const correctKeys = answerIngredients.map(({ canonicalKey }) => canonicalKey);
  const groundedKeys = options?.visualQuality ? undefined : recipeEvidenceKeys(source, version);
  if (groundedKeys) {
    const ungrounded = correctKeys.findIndex((key) => !groundedKeys.has(key));
    if (ungrounded >= 0) return contentFailure("correct_key_not_grounded", ["answerIngredients", ungrounded, "canonicalKey"]);
  }
  return {
    success: true,
    blueprint: {
      ...(version !== STATIC_INGREDIENT_CATALOG_VERSION && { ingredientCatalogVersion: version }),
      puzzleDate: date, sourceId: source.id, dishNameKo: source.menuName,
      basePromptEn, baseIngredientKeys: [], scenePromptEn, correctKeys, ingredients,
      ...(positions && { placementPositionsEn: positions }),
    },
  };
}

export function diagnoseDailyPuzzleBlueprint(
  payload: unknown, date: string, sources: readonly DailyBlueprintSource[],
  version: StaticIngredientCatalogVersion = STATIC_INGREDIENT_CATALOG_VERSION,
  options?: BlueprintRequestOptions,
): BlueprintValidation {
  if (!sources.length) return schemaFailure("no_menu_candidates", ["sourceId"]);
  if (!authoringDateSchema.safeParse(date).success) return schemaFailure("invalid_date", ["puzzleDate"]);
  const parsed = dailyPuzzleBlueprintSchema(date, sources.map(({ id }) => id), version, options?.placementLayout).safeParse(payload);
  if (!parsed.success) return invalidSchema(parsed.error.issues[0]);
  const blueprint = parsed.data;
  const source = sources.find(({ id }) => id === blueprint.sourceId)!;
  if (blueprint.dishNameKo !== source.menuName) return contentFailure("menu_name_mismatch", ["dishNameKo"]);

  const { ingredients, correctKeys, baseIngredientKeys } = blueprint;
  const ingredientKeys = ingredients.map(({ canonicalKey }) => canonicalKey);
  const duplicateIngredient = duplicateIndex(ingredientKeys);
  if (duplicateIngredient >= 0) return contentFailure("duplicate_ingredient", ["ingredients", duplicateIngredient, "canonicalKey"]);
  const duplicateCorrect = duplicateIndex(correctKeys);
  if (duplicateCorrect >= 0) return contentFailure("duplicate_correct_key", ["correctKeys", duplicateCorrect]);
  const duplicateBase = duplicateIndex(baseIngredientKeys);
  if (duplicateBase >= 0) return contentFailure("duplicate_base_key", ["baseIngredientKeys", duplicateBase]);

  const candidates = new Set(ingredientKeys);
  const groundedKeys = options?.visualQuality ? undefined : recipeEvidenceKeys(source, version);
  for (const [index, key] of correctKeys.entries()) {
    if (!candidates.has(key)) return contentFailure("correct_key_not_candidate", ["correctKeys", index]);
    if (groundedKeys && !groundedKeys.has(key)) return contentFailure("correct_key_not_grounded", ["correctKeys", index]);
  }
  const baseCandidate = baseIngredientKeys.findIndex((key) => candidates.has(key));
  if (baseCandidate >= 0) return contentFailure("base_key_is_candidate", ["baseIngredientKeys", baseCandidate]);

  return { success: true, blueprint };
}

export function validateDailyPuzzleBlueprint(
  payload: unknown, date: string, sources: readonly DailyBlueprintSource[],
  version: StaticIngredientCatalogVersion = STATIC_INGREDIENT_CATALOG_VERSION,
  options?: BlueprintRequestOptions,
): DailyPuzzleBlueprint | undefined {
  const result = diagnoseDailyPuzzleBlueprint(payload, date, sources, version, options);
  return result.success ? result.blueprint : undefined;
}

export function validateSavedDailyPuzzleBlueprint(
  payload: unknown, date: string, source: DailyBlueprintSource, authoredTitle: string,
  version: StaticIngredientCatalogVersion = STATIC_INGREDIENT_CATALOG_VERSION,
  options?: BlueprintRequestOptions,
) {
  // The sealed recipe stores the authored title. The representative display names can be migrated independently.
  return validateDailyPuzzleBlueprint(payload, date, [{ ...source, menuName: authoredTitle }], version, options);
}

export function resolveBlueprintIngredientCatalogVersion(blueprint: { ingredientCatalogVersion?: unknown }) {
  const version = blueprint.ingredientCatalogVersion === undefined
    ? STATIC_INGREDIENT_CATALOG_VERSION : blueprint.ingredientCatalogVersion;
  return isStaticIngredientCatalogVersion(version) ? version : undefined;
}

export function resolvePuzzleIngredientCatalogVersion({ blueprint, ingredientCatalogVersion }: {
  blueprint: DailyPuzzleBlueprint | null;
  ingredientCatalogVersion?: string | null;
}) {
  if (!blueprint || typeof blueprint !== "object" || Array.isArray(blueprint)) return undefined;
  // Pre-migration puzzle rows and review backups use v1 when the column is absent.
  const storedVersion = ingredientCatalogVersion ?? STATIC_INGREDIENT_CATALOG_VERSION;
  const blueprintVersion = resolveBlueprintIngredientCatalogVersion(blueprint);
  return blueprintVersion === storedVersion ? blueprintVersion : undefined;
}

export function blueprintOptionKeys(
  blueprint: DailyPuzzleBlueprint, { slots }: PuzzlePublicData, version = resolveBlueprintIngredientCatalogVersion(blueprint),
) {
  if (!version || version !== resolveBlueprintIngredientCatalogVersion(blueprint)) return undefined;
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
      slot.options.some(({ label }, index) => label !== staticIngredientForKey(canonicalKeys[index], version)?.label)) {
    return undefined;
  }
  return new Map(ids.map((id, index) => [id, canonicalKeys[index]]));
}

export function buildBlueprintRecipe(
  blueprint: DailyPuzzleBlueprint, storedData?: PuzzlePublicData, version = resolveBlueprintIngredientCatalogVersion(blueprint),
): AuthoredRecipe | undefined {
  if (!version || version !== resolveBlueprintIngredientCatalogVersion(blueprint)) return undefined;
  const slots = storedData?.slots ?? [{
    id: BLUEPRINT_SLOT_ID,
    label: BLUEPRINT_SLOT_LABEL,
    options: blueprint.ingredients.map(({ canonicalKey }, index) => ({
      id: `${BLUEPRINT_OPTION_ID_PREFIX}${index + BLUEPRINT_OPTION_NUMBER_START}`, label: staticIngredientForKey(canonicalKey, version)?.label ?? "",
    })),
  }];
  const optionKeys = blueprintOptionKeys(blueprint, { slots }, version);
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
  const ingredientIcons = staticIngredientIcons(recipe, recipe.publicData, version);
  if (!ingredientIcons) return undefined;
  recipe.publicData.ingredientIcons = ingredientIcons;
  return recipe;
}
