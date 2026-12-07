import type { CookResult, DailyPuzzle, RecipeAnswer } from "@/entities/puzzle/model/contracts";
import {
  blueprintOptionKeys, DAILY_PUZZLE_BLUEPRINT_VERSION, resolvePuzzleIngredientCatalogVersion,
} from "@/server/authoring/daily-puzzle-blueprint";
import { staticIngredientCatalog, staticIngredientForKey } from "@/server/authoring/static-ingredient-catalog";
import type { DailyPuzzle as StoredPuzzle } from "@/server/db/schema";

type NamedPuzzle = Pick<StoredPuzzle,
  "menuName" | "menuNameEn" | "publicData" | "blueprint" | "blueprintVersion" | "ingredientCatalogVersion">;

// An ambiguous legacy label cannot establish a catalog link.
const legacyLabels = new Map<string, string | undefined>();
for (const { label, nameEn } of staticIngredientCatalog) {
  const key = label.normalize("NFC");
  legacyLabels.set(key, legacyLabels.has(key) ? undefined : nameEn);
}

const legacySlots = new Map([
  ["밥과 면", "Rice and noodles"],
  ["주재료", "Main ingredient"],
  ["채소", "Vegetable"],
  ["양념", "Seasoning"],
  ["고명", "Topping"],
  ["재료", "Ingredient"],
]);

function withEnglishLabel<T>(value: T, labelEn?: string) {
  return labelEn === undefined ? value : { ...value, labelEn };
}

export function puzzleDisplayNames(puzzle: NamedPuzzle) {
  const { blueprint, blueprintVersion, ingredientCatalogVersion, publicData, menuName, menuNameEn } = puzzle;
  const catalogVersion = blueprintVersion === DAILY_PUZZLE_BLUEPRINT_VERSION
    ? resolvePuzzleIngredientCatalogVersion(puzzle) : undefined;
  const optionKeys = blueprint && catalogVersion ? blueprintOptionKeys(blueprint, publicData, catalogVersion) : undefined;
  const legacy = blueprint === null && blueprintVersion === null && ingredientCatalogVersion === null;
  const poolsById = new Map(publicData.ingredientPool?.map((entry) => [entry.id, entry]));
  const optionsBySlot = new Map(publicData.slots.map(({ id, options }) =>
    [id, new Map(options.map(({ id, label }) => [id, label]))],
  ));

  function optionNames(slotId: string, optionId: string, storedLabel?: string) {
    const entry = poolsById.get(optionId);
    const actualSlot = entry?.slotId ?? slotId;
    const actualOption = entry?.optionId ?? optionId;
    const label = optionsBySlot.get(actualSlot)?.get(actualOption) ?? storedLabel;
    const key = optionKeys?.get(actualOption);
    if (key && catalogVersion) return { label, labelEn: staticIngredientForKey(key, catalogVersion)?.nameEn };
    if (!legacy) return { label, labelEn: undefined };

    const linked = staticIngredientForKey(actualOption);
    const labelEn = label && (linked?.label === label ? linked.nameEn : legacyLabels.get(label.trim().normalize("NFC")));
    return { label, labelEn };
  }

  function recipe(answer: RecipeAnswer): RecipeAnswer {
    return {
      ...answer,
      title: menuName,
      titleEn: menuNameEn,
      slots: answer.slots.map((slot) => ({
        ...slot,
        optionLabelEn: optionNames(slot.slotId, slot.optionId, slot.optionLabel).labelEn,
        slotLabelEn: legacySlots.get(slot.slotLabel),
      })),
      ...(answer.distractors && {
        distractors: answer.distractors.map((ingredient) =>
          withEnglishLabel(ingredient, optionNames(ingredient.id, ingredient.id, ingredient.label).labelEn),
        ),
      }),
    };
  }

  return {
    recipe,
    attempt(result: CookResult): CookResult {
      return {
        ...result,
        slots: result.slots.map((slot) => {
          const { label, labelEn } = optionNames(slot.slotId, slot.optionId, slot.label);
          return withEnglishLabel(
            publicData.ingredientIcons && !slot.label && label ? { ...slot, label } : slot,
            labelEn,
          );
        }),
        ...(result.completed && result.recipe && { recipe: recipe(result.recipe) }),
      };
    },
    options(options: Pick<DailyPuzzle, "slots" | "ingredients">): typeof options {
      return {
        slots: options.slots.map((slot) => ({
          ...withEnglishLabel(slot, legacySlots.get(slot.label)),
          options: slot.options.map((option) => withEnglishLabel(option, optionNames(slot.id, option.id, option.label).labelEn)),
        })),
        ...(options.ingredients && {
          ingredients: options.ingredients.map((ingredient) => "label" in ingredient
            ? withEnglishLabel(ingredient, optionNames(ingredient.id, ingredient.id, ingredient.label).labelEn)
            : ingredient),
        }),
      };
    },
  };
}
