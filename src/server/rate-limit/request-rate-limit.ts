import { createHmac } from "node:crypto";

import { SECONDS_PER_MINUTE } from "@/shared/lib/time-units";
import type { FoodleDatabase } from "@/server/db/client";

import { verifiedClientIp } from "./client-ip";
import { reserveRequest } from "./store";

const policies = {
  "admin-login": { limit: 10, windowSeconds: 15 * SECONDS_PER_MINUTE },
  "leaderboard-submit": { limit: 10, windowSeconds: SECONDS_PER_MINUTE },
};

export type RequestRateLimitScope = keyof typeof policies;
export type RequestRateLimitResult =
  | { status: "allowed" | "forbidden" | "unavailable" }
  | { status: "limited"; retryAfter: number };

export async function checkRequestRateLimit(
  database: FoodleDatabase,
  headers: Headers,
  scope: RequestRateLimitScope,
): Promise<RequestRateLimitResult> {
  try {
    const client = verifiedClientIp(headers);
    if (client.status !== "verified") return { status: client.status };

    const clientKey = createHmac("sha256", client.rateLimitKey).update(scope).update("\0").update(client.ip).digest("hex");
    const { limit, windowSeconds } = policies[scope];
    const retryAfter = await reserveRequest(database, scope, clientKey, limit, windowSeconds);
    return retryAfter === null ? { status: "allowed" } : { status: "limited", retryAfter };
  } catch {
    return { status: "unavailable" };
  }
}
