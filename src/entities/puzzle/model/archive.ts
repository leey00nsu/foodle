import type { CookbookCategory } from "./cookbook-catalog";
import type { DailyLeaderboard } from "./leaderboard";

export type ArchivedDish = {
  date: string;
  title: string;
  imageUrl: string;
};

export type CookbookDish = ArchivedDish & {
  puzzleId: string;
  category?: CookbookCategory;
};

export type CookbookSnapshot = {
  date: string;
  currentPuzzleId: string | null;
  dishes: CookbookDish[];
};

type ArchiveLeaderboard = Pick<DailyLeaderboard, "registeredCount" | "entries" | "myEntry">;

type RevealedArchiveDetail = ArchivedDish & {
  locked?: never;
  ingredientLabels: string[];
  ingredientIconUrls?: string[];
  leaderboard: ArchiveLeaderboard;
};

export type ArchiveDetail = RevealedArchiveDetail | {
  date: string;
  locked: true;
  leaderboard: ArchiveLeaderboard;
};
