export type PuzzleOption = {
  id: string;
  label: string;
};

export type PuzzleSlot = {
  id: string;
  label: string;
  options: PuzzleOption[];
};

export type PuzzlePublicData = {
  slots: PuzzleSlot[];
};

export function publicPuzzleSlots(publicData: PuzzlePublicData): PuzzleSlot[] {
  return publicData.slots.map(({ id, label, options }) => ({
    id,
    label,
    options: options.map(({ id, label }) => ({ id, label })),
  }));
}

export type RecipeAnswer = {
  title: string;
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
};

export type TodayPuzzle = {
  status: "available";
  puzzle: DailyPuzzle;
  progress: PuzzleProgress;
};

export type TodayPuzzleResponse = TodayPuzzle | { status: "unavailable" };
