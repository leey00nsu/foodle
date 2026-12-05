import { createHash, randomBytes } from "node:crypto";

import { PLAYER_SESSION_MAX_AGE_DAYS } from "@/entities/puzzle/model/play-scope";
import { SECONDS_PER_DAY } from "@/shared/lib/time-units";

export const SESSION_COOKIE_NAME = "foodle_session";
export const PLAYER_SESSION_MAX_AGE_SECONDS = PLAYER_SESSION_MAX_AGE_DAYS * SECONDS_PER_DAY;
const PLAYER_SESSION_TOKEN_BYTES = 32;
const PLAY_SCOPE_HASH_NAMESPACE = "foodle:play-scope:v1\0";

export function createSessionToken(): string {
  return randomBytes(PLAYER_SESSION_TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function playScopeForSession(token: string): string {
  return createHash("sha256").update(PLAY_SCOPE_HASH_NAMESPACE).update(token).digest("hex");
}

export function readSessionToken(request: Request): string | undefined {
  return request.headers.get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.slice(SESSION_COOKIE_NAME.length + 1);
}
