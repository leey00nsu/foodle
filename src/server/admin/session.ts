import "server-only";

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lte, or, sql } from "drizzle-orm";
import { SignJWT, errors, jwtVerify } from "jose";

import type { FoodleDatabase } from "@/server/db/client";
import { adminLoginLimits, adminSessions } from "@/server/db/schema";

export const ADMIN_SESSION_COOKIE = "foodle_admin_session";
export const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
const LOGIN_ATTEMPT_LIMIT = 10;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_SCOPE = "operator";
const TOKEN_ISSUER = "foodle";
const TOKEN_AUDIENCE = "foodle-admin";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function adminConfig() {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.ADMIN_SESSION_SECRET;
  const production = process.env.NODE_ENV === "production";
  const origin = process.env.ADMIN_ORIGIN || (production
    ? "https://foodle.code-orangutan.site"
    : "http://localhost:3000");
  const url = URL.parse(origin);

  if (
    !password?.trim() || !secret?.trim() || Buffer.byteLength(secret) < 32 ||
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

export async function reserveAdminLoginAttempt(db: FoodleDatabase): Promise<number | null> {
  const now = new Date();
  const resetsAt = new Date(now.getTime() + LOGIN_WINDOW_SECONDS * 1000);
  const expired = lte(adminLoginLimits.resetsAt, now);
  const [attempt] = await db.insert(adminLoginLimits)
    .values({ scope: LOGIN_SCOPE, attempts: 1, resetsAt })
    .onConflictDoUpdate({
      target: adminLoginLimits.scope,
      set: {
        attempts: sql`case when ${expired} then 1 else ${adminLoginLimits.attempts} + 1 end`,
        resetsAt: sql`case when ${expired} then excluded.resets_at else ${adminLoginLimits.resetsAt} end`,
      },
      setWhere: or(expired, sql`${adminLoginLimits.attempts} < ${LOGIN_ATTEMPT_LIMIT}`),
    })
    .returning({ attempts: adminLoginLimits.attempts });

  if (attempt) return null;

  const [limit] = await db.select({ resetsAt: adminLoginLimits.resetsAt })
    .from(adminLoginLimits).where(eq(adminLoginLimits.scope, LOGIN_SCOPE));
  return limit ? Math.max(1, Math.ceil((limit.resetsAt.getTime() - now.getTime()) / 1000)) : 1;
}

export async function createAdminSession(db: FoodleDatabase, config: AdminConfig) {
  const id = randomUUID();
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = new Date((issuedAt + ADMIN_SESSION_SECONDS) * 1000);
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
  if (!token || token.length > 1024) return null;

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
