import { z } from "zod";

import type { PuzzlePublicData } from "@/entities/puzzle";
import { buildIngredientPool } from "@/server/ingredient-pool";

import { blueprintIngredientMentions } from "./blueprint-ingredient-mentions";
import type { BlueprintRecipeSource } from "./blueprint-recipe-sources";
import { authoringDateSchema, INGREDIENT_ICON_COUNT, type AuthoredRecipe } from "./recipe-contract";
import { staticIngredientCatalog, staticIngredientForKey, staticIngredientIcons } from "./static-ingredient-catalog";

export const DAILY_PUZZLE_BLUEPRINT_VERSION = "daily-blueprint-v1";

const catalogKey = z.enum(staticIngredientCatalog.map(({ key }) => key));
const answerCount = 3;

export function dailyPuzzleBlueprintSchema(date: string, sourceIds: readonly string[]) {
  return z.strictObject({
    puzzleDate: z.enum([date]),
    sourceId: z.enum(sourceIds),
    dishNameKo: z.string().min(1).max(60),
    basePromptEn: z.string().min(1).max(600),
    baseIngredientKeys: z.array(catalogKey).max(staticIngredientCatalog.length),
    scenePromptEn: z.string().min(1).max(400),
    correctKeys: z.array(catalogKey).length(answerCount),
    ingredients: z.array(z.strictObject({
      canonicalKey: catalogKey,
      dishPromptEn: z.string().min(1).max(300),
    })).length(INGREDIENT_ICON_COUNT),
  });
}

export type DailyPuzzleBlueprint = z.infer<ReturnType<typeof dailyPuzzleBlueprintSchema>>;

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

export function validateDailyPuzzleBlueprint(
  payload: unknown, date: string, sources: readonly BlueprintRecipeSource[],
): DailyPuzzleBlueprint | undefined {
  if (!sources.length || !authoringDateSchema.safeParse(date).success) return undefined;
  const parsed = dailyPuzzleBlueprintSchema(date, sources.map(({ id }) => id)).safeParse(payload);
  if (!parsed.success) return undefined;
  const blueprint = parsed.data;
  const source = sources.find(({ id }) => id === blueprint.sourceId);
  if (!source || blueprint.dishNameKo !== source.menuName) return undefined;

  const { ingredients, correctKeys, baseIngredientKeys, basePromptEn, scenePromptEn } = blueprint;
  const candidates = new Set(ingredients.map(({ canonicalKey }) => canonicalKey));
  const correct = new Set(correctKeys);
  const baseKeys = new Set(baseIngredientKeys);
  const groundedKeys = new Set(source.ingredientEvidence.map(({ canonicalKey }) => canonicalKey));
  if (candidates.size !== INGREDIENT_ICON_COUNT || correct.size !== answerCount ||
      baseKeys.size !== baseIngredientKeys.length ||
      correctKeys.some((key) => !candidates.has(key) || !groundedKeys.has(key)) ||
      baseIngredientKeys.some((key) => candidates.has(key))) return undefined;

  if (!isEnglishText(basePromptEn) || containsScene(basePromptEn) ||
      !isEnglishText(scenePromptEn) || !containsScene(scenePromptEn) || sceneFoodTerms.test(scenePromptEn) ||
      blueprintIngredientMentions(scenePromptEn).length > 0) return undefined;

  const baseMentions = blueprintIngredientMentions(basePromptEn);
  const namedBaseKeys = new Set(baseMentions.flatMap(({ kind, keys }) => kind === "catalog" ? keys : []));
  if (namedBaseKeys.size !== baseKeys.size || baseIngredientKeys.some((key) => !namedBaseKeys.has(key)) ||
      baseMentions.some(({ keys }) => keys.some((key) => candidates.has(key)))) return undefined;

  for (const { canonicalKey, dishPromptEn } of ingredients) {
    if (!isEnglishText(dishPromptEn) || containsScene(dishPromptEn)) return undefined;
    const mentions = blueprintIngredientMentions(dishPromptEn);
    if (!mentions.some(({ kind, keys }) => kind === "catalog" && keys.includes(canonicalKey)) ||
        mentions.some(({ kind, keys }) => kind === "outside" ||
          (kind === "catalog" ? keys[0] !== canonicalKey : !keys.includes(canonicalKey)))) return undefined;
  }
  return blueprint;
}

export function blueprintOptionKeys(blueprint: DailyPuzzleBlueprint, { slots }: PuzzlePublicData) {
  const [slot] = slots;
  if (slots.length !== 1 || !slot.id || slot.label !== "재료" ||
      slot.options.length !== INGREDIENT_ICON_COUNT ||
      !Array.isArray(blueprint.ingredients) || blueprint.ingredients.length !== INGREDIENT_ICON_COUNT) {
    return undefined;
  }
  const ids = slot.options.map(({ id }) => id);
  const canonicalKeys = blueprint.ingredients.map(({ canonicalKey }) => canonicalKey);
  // Early reservations used positional IDs. Keep the saved option IDs and verify their catalog mapping.
  const matchesIds = ids.every((id, index) => id === canonicalKeys[index]) ||
    [0, 1].some((offset) => ids.every((id, index) => id === `option-${index + offset}`));
  if (!matchesIds || new Set(ids).size !== INGREDIENT_ICON_COUNT ||
      slot.options.some(({ label }, index) => label !== staticIngredientForKey(canonicalKeys[index])?.label)) {
    return undefined;
  }
  return new Map(ids.map((id, index) => [id, canonicalKeys[index]]));
}

export function buildBlueprintRecipe(
  blueprint: DailyPuzzleBlueprint, storedData?: PuzzlePublicData,
): AuthoredRecipe | undefined {
  const slots = storedData?.slots ?? [{
    id: "ingredients",
    label: "재료",
    options: blueprint.ingredients.map(({ canonicalKey }, index) => ({
      id: `option-${index + 1}`, label: staticIngredientForKey(canonicalKey)?.label ?? "",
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
  if (!ingredientPool || ingredientPool.length !== INGREDIENT_ICON_COUNT ||
      new Set(ingredientPool.map(({ optionId }) => optionId)).size !== INGREDIENT_ICON_COUNT ||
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
