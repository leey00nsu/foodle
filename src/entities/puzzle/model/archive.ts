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

export type ArchiveDetail = ArchivedDish & {
  ingredientLabels: string[];
  ingredientIconUrls?: string[];
  leaderboard: Pick<DailyLeaderboard, "registeredCount" | "entries" | "myEntry">;
};
