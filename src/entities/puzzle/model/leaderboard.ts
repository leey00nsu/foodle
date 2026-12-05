export const DAILY_LEADERBOARD_LIMIT = 20;
export const LEADERBOARD_NICKNAME_LIMIT = 20;
export const LEADERBOARD_PERCENT_DECIMAL_PLACES = 1;

export type DailyPlayStats = {
  completed: number;
  successRate: number | null;
  distribution: {
    firstTry: number;
    secondTry: number;
    thirdTry: number;
    failed: number;
  };
};

export type LeaderboardEntry = {
  rank: number;
  nickname: string;
  attempts: number;
  stars: number;
};

export type DailyLeaderboard = {
  date: string;
  stats: DailyPlayStats;
  registeredCount: number;
  entries: LeaderboardEntry[];
  myEntry: (LeaderboardEntry & { topIndex: number | null }) | null;
};

export type LeaderboardErrorCode =
  | "INVALID_REGISTRATION"
  | "SESSION_REQUIRED"
  | "PUZZLE_UNAVAILABLE"
  | "REGISTRATION_CLOSED"
  | "REGISTRATION_INELIGIBLE"
  | "REGISTRATION_EDGE_FORBIDDEN"
  | "REGISTRATION_LIMIT"
  | "LEADERBOARD_UNAVAILABLE";
