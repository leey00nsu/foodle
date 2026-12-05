import { randomUUID } from "node:crypto";

// The provider attempt includes the initial generation.
export const MAX_COMBINATION_BATCH_IMAGE_ATTEMPTS = 3;

export function createCombinationBatchRetryKey(): string {
  return `foodle-retry-${randomUUID()}`;
}
