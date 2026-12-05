import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { FIXTURE_TARGET_IMAGE_FILE, FIXTURE_TARGET_IMAGE_PATH } from "@/server/play/fixture-image";
import { SHARE_IMAGE_ROLES } from "@/entities/puzzle/model/share-image-role";
import type { FoodleDatabase } from "@/server/db/client";
import { cookAttempts, dailyPuzzles, gameSessions } from "@/server/db/schema";
import { getLeesfieldAssetHost, isLeesfieldAssetUrl } from "@/server/generation/image-profile";

import { hashSessionToken, readSessionToken } from "./session";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 5_000;
const query = z.strictObject({ puzzleId: z.uuid(), role: z.enum(SHARE_IMAGE_ROLES) });
const SHARE_IMAGE_QUERY_FIELD_COUNT = Object.keys(query.shape).length;
const checks: Record<string, (bytes: Buffer) => boolean> = {
  "image/png": (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  "image/jpeg": (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  "image/webp": (bytes) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
};
const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

function imageResponse(bytes: Uint8Array<ArrayBuffer>, type: string) {
  return new Response(bytes, {
    headers: { ...privateHeaders, "Content-Type": type, "Content-Length": String(bytes.byteLength) },
  });
}

async function fetchRemoteImage(url: string, requestSignal: AbortSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]);
  const upstream = await fetch(url, {
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    headers: { Accept: "image/png, image/jpeg, image/webp" },
    signal,
  });
  const type = upstream.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() ?? "";
  const size = upstream.headers.get("content-length");
  if (upstream.status !== 200 || !Object.hasOwn(checks, type) || !upstream.body ||
      (size !== null && (!/^\d+$/.test(size) || Number(size) > MAX_IMAGE_BYTES))) {
    await upstream.body?.cancel();
    throw new Error("Unusable image response");
  }

  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_IMAGE_BYTES) throw new Error("Image response too large");
      chunks.push(value);
    }
  } finally {
    try {
      await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
  const bytes = Buffer.concat(chunks, bytesRead);
  if (!checks[type](bytes)) throw new Error("Image type does not match its contents");
  return imageResponse(bytes, type);
}

export async function handleShareImageRequest(request: Request, database: FoodleDatabase) {
  const params = new URL(request.url).searchParams;
  const parsed = query.safeParse(Object.fromEntries(params));
  if (!parsed.success || params.size !== SHARE_IMAGE_QUERY_FIELD_COUNT) {
    return new Response(null, { status: 400, headers: privateHeaders });
  }

  const sessionToken = readSessionToken(request);
  const { puzzleId, role } = parsed.data;
  const [outcome] = sessionToken ? await database
    .select({ target: dailyPuzzles.targetImageUrl, latest: cookAttempts.result })
    .from(gameSessions)
    .innerJoin(dailyPuzzles, eq(dailyPuzzles.id, gameSessions.puzzleId))
    .innerJoin(cookAttempts, and(
      eq(cookAttempts.sessionId, gameSessions.id),
      eq(cookAttempts.attemptNumber, gameSessions.attemptCount),
    ))
    .where(and(
      eq(gameSessions.puzzleId, puzzleId),
      eq(gameSessions.tokenHash, hashSessionToken(sessionToken)),
      eq(gameSessions.completed, true),
      eq(dailyPuzzles.status, "published"),
    )) : [];
  const url = role === "target" ? outcome?.target : outcome?.latest.imageUrl;
  if (!url) return new Response(null, { status: 404, headers: privateHeaders });

  try {
    if (url === FIXTURE_TARGET_IMAGE_PATH) {
      return imageResponse(await readFile(join(process.cwd(), "public", FIXTURE_TARGET_IMAGE_FILE)), "image/svg+xml");
    }
    const assetHost = getLeesfieldAssetHost();
    if (!isLeesfieldAssetUrl(url, assetHost)) {
      return new Response(null, { status: 404, headers: privateHeaders });
    }
    return await fetchRemoteImage(url, request.signal);
  } catch {
    return new Response(null, { status: 502, headers: privateHeaders });
  }
}
