export type GameErrorCode =
  | "INVALID_REQUEST"
  | "SESSION_REQUIRED"
  | "PUZZLE_NOT_FOUND"
  | "PUZZLE_EXPIRED"
  | "SUBMISSION_CONFLICT"
  | "GAME_COMPLETED"
  | "COOK_PENDING"
  | "SUBMISSION_NOT_FOUND"
  | "GENERATION_RATE_LIMITED"
  | "IMAGE_GENERATION_FAILED";

const statusByCode: Record<GameErrorCode, number> = {
  INVALID_REQUEST: 400,
  SESSION_REQUIRED: 428,
  PUZZLE_NOT_FOUND: 404,
  PUZZLE_EXPIRED: 409,
  SUBMISSION_CONFLICT: 409,
  GAME_COMPLETED: 409,
  COOK_PENDING: 409,
  SUBMISSION_NOT_FOUND: 404,
  GENERATION_RATE_LIMITED: 429,
  IMAGE_GENERATION_FAILED: 502,
};

export class GameError extends Error {
  readonly status: number;
  readonly reloadToday: boolean;
  readonly retryAfterSeconds?: number;

  constructor(
    readonly code: GameErrorCode,
    message: string,
    options: { reloadToday?: boolean; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = "GameError";
    this.status = statusByCode[code];
    this.reloadToday = options.reloadToday ?? false;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}
