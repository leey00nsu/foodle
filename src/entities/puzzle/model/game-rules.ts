export const MAX_ATTEMPTS = 3;
export const MAX_STARS = MAX_ATTEMPTS;
export const STAR_VALUES: readonly number[] = Array.from({ length: MAX_STARS }, (_, index) => index + 1);

export const INGREDIENT_SELECTION_COUNT = 3;
export const INGREDIENT_CANDIDATE_COUNT = 12;
export const INGREDIENT_COMBINATION_COUNT = 220;

export const LEGACY_THREE_SLOT_COUNT = 3;
export const LEGACY_FIVE_SLOT_COUNT = 5;

export function starsForSuccess(attemptNumber: number): number {
  return MAX_STARS + 1 - attemptNumber;
}
