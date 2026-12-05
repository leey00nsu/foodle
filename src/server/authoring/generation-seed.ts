import { randomInt } from "node:crypto";

import { MAX_REGENERATION_SEED } from "@/entities/puzzle/model/blueprint";

export function randomGenerationSeed(): number {
  return randomInt(0, MAX_REGENERATION_SEED + 1);
}
