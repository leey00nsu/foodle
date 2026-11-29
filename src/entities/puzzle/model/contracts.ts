import type { CatalogMenu } from "./cookbook-catalog";

export type PuzzleOption = {
  id: string;
  label: string;
};

export type PuzzleIngredient = PuzzleOption | { id: string; iconUrl: string; labelLength: number };

export type PuzzleSlot = {
  id: string;
  label: string;
  options: PuzzleOption[];
};

export type IngredientPoolEntry = CookSelection & { id: string };

export type PuzzlePublicData = {
  slots: PuzzleSlot[];
  ingredientPool?: IngredientPoolEntry[];
  ingredientIcons?: Record<string, string>;
};

export type RecipeAnswer = {
  title: string;
  distractors?: PuzzleOption[];
  slots: Array<{
    slotId: string;
    slotLabel: string;
    optionId: string;
    optionLabel: string;
  }>;
};

export type CookSelection = {
  slotId: string;
  optionId: string;
};

export type SlotResult = CookSelection & {
  correct: boolean;
  label?: string;
};

export type CookResult = {
  puzzleId: string;
  submissionId: string;
  attemptNumber: number;
  slots: SlotResult[];
  remainingAttempts: number;
  completed: boolean;
  success: boolean;
  stars: number | null;
  recipe?: RecipeAnswer;
  catalogMenu?: CatalogMenu;
  imageUrl?: string;
};

export type PendingCook = {
  status: "pending";
  puzzleId: string;
  submissionId: string;
};

export type CookResponse = CookResult | PendingCook;

export type DailyPuzzle = {
  id: string;
  date: string;
  targetImageUrl: string;
  slots: PuzzleSlot[];
  ingredients?: PuzzleIngredient[];
};

export type PuzzleProgress = {
  attemptsUsed: number;
  remainingAttempts: number;
  completed: boolean;
  success: boolean;
  stars: number | null;
  attempts: CookResult[];
  pending?: PendingCook;
  recipe?: RecipeAnswer;
  catalogMenu?: CatalogMenu;
};

export type TodayPuzzle = {
  status: "available";
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
};

export type TodayPuzzleResponse = TodayPuzzle | { status: "unavailable" };
