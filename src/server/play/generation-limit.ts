import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { sql } from "drizzle-orm";

import type { FoodleDatabase } from "@/server/db/client";
import { generationLimitBuckets } from "@/server/db/schema";
import { startOfKstDay } from "@/shared/lib/kst-date";

import { GameError } from "./game-errors";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const DEFAULT_DAILY_LIMIT = 100;
const HEADER_NAME = /^[!#$%&'*+.^_`|~\w-]+$/;

function clientBucketKey(headers: Headers): string {
  const header = process.env.FOODLE_TRUSTED_IP_HEADER;
  const secret = process.env.FOODLE_GENERATION_LIMIT_SECRET;
  if (!header || !HEADER_NAME.test(header) || !secret) return "shared";

  const value = headers.get(header);
  if (!value || value.includes("%")) return "shared";
  const version = isIP(value);
  if (!version) return "shared";

  let ip = value;
  if (version === 6) {
    ip = new URL("http://[" + value + "]").hostname.slice(1, -1);
    const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(ip);
    if (mapped) {
      ip = mapped.slice(1).flatMap((word) => {
        const number = Number.parseInt(word, 16);
        return [number >> 8, number & 255];
      }).join(".");
    }
  }
  return createHmac("sha256", secret).update(ip).digest("hex");
}

function dailyLimit(): number {
  const value = process.env.FOODLE_DAILY_GENERATION_LIMIT;
  if (!value || !/^\d+$/.test(value)) return DEFAULT_DAILY_LIMIT;
  const limit = Number(value);
  return limit <= 2_147_483_647 ? limit : DEFAULT_DAILY_LIMIT;
}

export async function reserveGeneration(tx: FoodleDatabase, headers: Headers, now: Date) {
  const minuteStart = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  const dayStart = startOfKstDay(now);
  const bucketKey = clientBucketKey(headers);
  type Scope = typeof generationLimitBuckets.$inferInsert.scope;
  const buckets: { scope: Scope; key: string; start: number; duration: number; limit: number }[] = [
    { scope: "ip-minute", key: bucketKey, start: minuteStart, duration: MINUTE_MS, limit: 5 },
    { scope: "ip-day", key: bucketKey, start: dayStart, duration: DAY_MS, limit: 20 },
    { scope: "global-day", key: "all", start: dayStart, duration: DAY_MS, limit: dailyLimit() },
  ];

  let retryAt = 0;
  // Every reservation takes locks in this order. A rejection rolls back all three writes.
  for (const { scope, key, start, duration, limit } of buckets) {
    const reserved = limit > 0 && await tx.insert(generationLimitBuckets)
      .values({ scope, bucketKey: key, windowStart: new Date(start), count: 1 })
      .onConflictDoUpdate({
        target: [generationLimitBuckets.scope, generationLimitBuckets.bucketKey, generationLimitBuckets.windowStart],
        set: { count: sql`${generationLimitBuckets.count} + 1` },
        setWhere: sql`${generationLimitBuckets.count} < ${limit}`,
      })
      .returning({ count: generationLimitBuckets.count });
    if (!reserved || reserved.length === 0) retryAt = Math.max(retryAt, start + duration);
  }

  if (retryAt) {
    throw new GameError("GENERATION_RATE_LIMITED", "새 요리 이미지 생성 한도에 도달했습니다.", {
      retryAfterSeconds: Math.max(1, Math.ceil((retryAt - now.getTime()) / 1000)),
    });
  }
}
