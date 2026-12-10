import type { DailyPuzzleBlueprint } from "./blueprint";
import type { DailyPuzzle, RecipeAnswer } from "./contracts";

export type PuzzleAssetCheck = {
  comboKey: string;
  imageUrl: string;
  status: "reachable" | "missing" | "unverified";
  checkedAt: string;
};

export type ReviewCombination = {
  comboKey: string;
  ingredients: string[];
  answer: boolean;
  status: "ready" | "waiting" | "failed" | "missing" | "replacing";
  imageUrl: string | null;
  assetCheck: PuzzleAssetCheck | null;
};

export type PuzzleReviewDetail = {
  version: string | null;
  held: boolean;
  phase: "waiting" | "blueprint" | "blueprintReady" | "queued" | "generating" |
    "complete" | "failed" | "repairing" | "repairFailed";
  native: boolean;
  mutable: boolean;
  blueprint: DailyPuzzleBlueprint | undefined;
  seed: number | undefined;
  sourceUrl: string | undefined;
  updatedAt: Date | undefined;
  failure: string | null | undefined;
  visualReviewReason: string | null;
  targetImageUrl: string | null | undefined;
  resultRecipe: { recipe: RecipeAnswer; options: Pick<DailyPuzzle, "ingredients" | "slots"> } | null | undefined;
  hasBackup: boolean;
  hasRepair: boolean;
  canConfirm: boolean;
  canResume: boolean;
  canReplace: boolean;
  canRepairMissing: boolean;
  missingCount: number;
  readyCount: number;
  answerReady: boolean;
  combinations: ReviewCombination[];
  history: {
    id: string;
    puzzleDate: string;
    action: string;
    success: boolean;
    reason: string | null;
    generationId: string | null;
    occurredAt: Date;
  }[];
};
