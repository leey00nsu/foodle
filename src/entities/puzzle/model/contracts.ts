import type { CatalogMenu } from "./cookbook-catalog";

export const PUZZLE_DISPLAY_NAMES_HEADER = "x-foodle-display-names";

type PuzzleOption = {
  id: string;
  label: string;
  labelEn?: string;
};

type PuzzleIngredient = PuzzleOption | { id: string; iconUrl: string; labelLength: number };

export type PuzzleSlot = {
  id: string;
  label: string;
  labelEn?: string;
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
  titleEn?: string;
  distractors?: PuzzleOption[];
  slots: Array<{
    slotId: string;
    slotLabel: string;
    slotLabelEn?: string;
    optionId: string;
    optionLabel: string;
    optionLabelEn?: string;
  }>;
};

export type CookSelection = {
  slotId: string;
  optionId: string;
};

export type SlotResult = CookSelection & {
  correct: boolean;
  label?: string;
  labelEn?: string;
};

export type PlayMode = "daily" | "archive";

export type CookResult = {
  // Older persisted results and older servers can omit this field.
  playMode?: PlayMode;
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

export type DailyPuzzle = {
  id: string;
  date: string;
  targetImageUrl: string;
  slots: PuzzleSlot[];
  ingredients?: PuzzleIngredient[];
};

export type PuzzleProgress = {
  playMode?: PlayMode;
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

export type ArchivePlayResponse =
  | (TodayPuzzle & { progress: PuzzleProgress & { playMode: PlayMode } })
  | { status: "not-ready" }
  | { status: "unavailable" };
