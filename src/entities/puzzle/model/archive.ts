import { blueprintCuisineCategories } from "@/shared/lib/blueprint-cuisine";

import type { PlayMode } from "./contracts";
import type { DailyLeaderboard } from "./leaderboard";

export const cookbookDishCategories = [...blueprintCuisineCategories, "unclassified"] as const;
export type CookbookDishCategory = typeof cookbookDishCategories[number];

export type EligiblePublication = { puzzleId: string; date: string };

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

type ArchiveSummary = {
  stats: DailyLeaderboard["stats"];
  leaderboard: Pick<DailyLeaderboard, "registeredCount" | "entries" | "myEntry">;
};

type RevealedArchiveDetail = ArchivedDish & {
  locked?: never;
  playMode: PlayMode;
  ingredientLabels: string[];
  ingredientLabelsEn?: (string | null)[];
  ingredientIconUrls?: string[];
};

export type ArchiveDetail = ArchiveSummary & (RevealedArchiveDetail | {
  date: string;
  locked: true;
  imageUrl: string;
  ready?: never;
  remainingAttempts?: never;
} | {
  date: string;
  locked: true;
  imageUrl: string;
  ready: boolean;
  remainingAttempts: number;
});
