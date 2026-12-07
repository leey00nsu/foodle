export const RESULT_FEEDBACK_MAX_LENGTH = 300;

export type ResultFeedbackInput = {
  puzzleId: string;
  requestId: string;
  message: string;
};

export type ResultFeedbackReceipt = { ok: true };

export type ResultFeedbackErrorCode =
  | "INVALID_FEEDBACK"
  | "SESSION_REQUIRED"
  | "FEEDBACK_INELIGIBLE"
  | "FEEDBACK_UNAVAILABLE";
