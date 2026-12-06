export const MENU_NAME_MAX_LENGTH = 60;

export type DishNames = { menuName: string; menuNameEn: string };

export type AuthoringStatus = "pending" | "failed" | "draft" | "published" | "occupied";

export type PuzzleReadiness = {
  puzzleDate: string;
  checkedAt: Date;
  status: AuthoringStatus | "missing";
  reason: string | null;
};

export type MenuDay = {
  date: string;
  revision: number;
  menuName: string | null;
  menuNameEn: string | null;
  failure: string | null;
  puzzleStatus: string | null;
  jobStatus: AuthoringStatus | null;
  jobPlanRevision: number | null;
  readiness: PuzzleReadiness | null;
  held: boolean;
};
