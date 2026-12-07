import { blueprintCuisineCategories } from "@/shared/lib/blueprint-cuisine";

import type { DailyLeaderboard } from "./leaderboard";

export const cookbookDishCategories = [...blueprintCuisineCategories, "unclassified"] as const;
export type CookbookDishCategory = typeof cookbookDishCategories[number];

type ArchivedDish = {
  date: string;
  title: string;
  titleEn?: string;
  imageUrl: string;
};

export type CookbookDish = ArchivedDish & {
  puzzleId: string;
  category: CookbookDishCategory;
};

export type CookbookSnapshot = {
  date: string;
  currentPuzzleId: string | null;
  currentDishName?: Pick<CookbookDish, "puzzleId" | "title" | "category"> & { titleEn: string };
  dishes: CookbookDish[];
};

type ArchiveLeaderboard = Pick<DailyLeaderboard, "registeredCount" | "entries" | "myEntry">;

type RevealedArchiveDetail = ArchivedDish & {
  locked?: never;
  ingredientLabels: string[];
  ingredientLabelsEn?: (string | null)[];
  ingredientIconUrls?: string[];
  leaderboard: ArchiveLeaderboard;
};

export type ArchiveDetail = RevealedArchiveDetail | {
  date: string;
  locked: true;
  leaderboard: ArchiveLeaderboard;
};
