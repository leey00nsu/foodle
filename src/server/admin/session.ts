import "server-only";

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import { SignJWT, errors, jwtVerify } from "jose";

import type { FoodleDatabase } from "@/server/db/client";
import { adminSessions } from "@/server/db/schema";
import { FOODLE_PUBLIC_ORIGIN } from "@/shared/lib/site-origin";
import { SECOND_MS, SECONDS_PER_HOUR } from "@/shared/lib/time-units";

export const ADMIN_SESSION_COOKIE = "foodle_admin_session";
export const ADMIN_SESSION_SECONDS = 8 * SECONDS_PER_HOUR;
const DEFAULT_LOCAL_ADMIN_ORIGIN = "http://localhost:3000";
const MIN_ADMIN_SESSION_SECRET_BYTES = 32;
const MAX_ADMIN_SESSION_TOKEN_LENGTH = 1024;
const TOKEN_ISSUER = "foodle";
const TOKEN_AUDIENCE = "foodle-admin";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function adminConfig() {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.ADMIN_SESSION_SECRET;
  const production = process.env.NODE_ENV === "production";
  const origin = process.env.ADMIN_ORIGIN || (production
    ? FOODLE_PUBLIC_ORIGIN
    : DEFAULT_LOCAL_ADMIN_ORIGIN);
  const url = URL.parse(origin);

  if (
    !password?.trim() || !secret?.trim() || Buffer.byteLength(secret) < MIN_ADMIN_SESSION_SECRET_BYTES ||
    !url || url.origin !== origin ||
    (url.protocol !== "https:" && (production || url.protocol !== "http:"))
  ) {
    return null;
  }

  return { password, key: new TextEncoder().encode(secret), origin, production };
}

export type AdminConfig = NonNullable<ReturnType<typeof adminConfig>>;

export function matchesAdminPassword(password: string, config: AdminConfig): boolean {
  const supplied = createHash("sha256").update(password).digest();
  const expected = createHash("sha256").update(config.password).digest();
  return timingSafeEqual(supplied, expected);
}

export async function createAdminSession(db: FoodleDatabase, config: AdminConfig) {
  const id = randomUUID();
  const issuedAt = Math.floor(Date.now() / SECOND_MS);
  const expiresAt = new Date((issuedAt + ADMIN_SESSION_SECONDS) * SECOND_MS);
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(TOKEN_ISSUER)
    .setAudience(TOKEN_AUDIENCE)
    .setJti(id)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ADMIN_SESSION_SECONDS)
    .sign(config.key);

  await db.transaction(async (tx) => {
    await tx.delete(adminSessions).where(lte(adminSessions.expiresAt, new Date()));
    await tx.insert(adminSessions).values({ id, expiresAt });
  });

  return { token, expiresAt };
}

export async function readAdminSession(db: FoodleDatabase, config: AdminConfig, token?: string) {
  if (!token || token.length > MAX_ADMIN_SESSION_TOKEN_LENGTH) return null;

  const now = new Date();
  let id: string | undefined;
  try {
    const { payload } = await jwtVerify(token, config.key, {
      algorithms: ["HS256"],
      typ: "JWT",
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE,
      requiredClaims: ["exp", "iat", "jti"],
      maxTokenAge: ADMIN_SESSION_SECONDS,
      currentDate: now,
    });
    id = payload.jti;
  } catch (error) {
    if (error instanceof errors.JOSEError || error instanceof TypeError) return null;
    throw error;
  }
  if (!id || !UUID_PATTERN.test(id)) return null;

  const [session] = await db.select().from(adminSessions)
    .where(and(eq(adminSessions.id, id), gt(adminSessions.expiresAt, now)));
  return session ?? null;
}

export async function revokeAdminSession(db: FoodleDatabase, id: string): Promise<void> {
  await db.delete(adminSessions).where(eq(adminSessions.id, id));
}
