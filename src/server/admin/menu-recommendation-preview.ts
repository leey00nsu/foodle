import "server-only";

import { SignJWT, errors, jwtVerify } from "jose";
import { z } from "zod";

import { llmMenuSourceSchema, type LlmMenuSource } from "@/server/authoring/llm-menu-source";
import { authoringDateSchema } from "@/server/authoring/recipe-contract";

import { adminConfig } from "./session";

const issuer = "foodle-admin";
const audience = "foodle-menu-recommendation";
const tokenType = "foodle-menu-preview+jwt";
const lifetimeSeconds = 5 * 60;
const scopeSchema = z.strictObject({
  date: authoringDateSchema,
  revision: z.int().nonnegative(),
  replaceStarted: z.boolean(),
  reviewVersion: z.uuid().nullable(),
});
type PreviewScope = z.infer<typeof scopeSchema>;

const previewSchema = z.object({ scope: scopeSchema, source: llmMenuSourceSchema });

function signingKey() {
  const config = adminConfig();
  if (!config) throw new Error("Missing admin configuration.");
  return config.key;
}

export function signMenuPreview(sessionId: string, scope: PreviewScope, source: LlmMenuSource) {
  return new SignJWT({ scope, source })
    .setProtectedHeader({ alg: "HS256", typ: tokenType })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(sessionId)
    .setIssuedAt()
    .setExpirationTime(`${lifetimeSeconds}s`)
    .sign(signingKey());
}

export async function readMenuPreview(token: string, sessionId: string, scope: PreviewScope) {
  try {
    const { payload } = await jwtVerify(token, signingKey(), {
      algorithms: ["HS256"], typ: tokenType, issuer, audience, subject: sessionId,
      requiredClaims: ["exp", "iat"], maxTokenAge: lifetimeSeconds,
    });
    const preview = previewSchema.safeParse(payload);
    if (!preview.success) return undefined;
    const claims = preview.data.scope;
    if (claims.date !== scope.date || claims.revision !== scope.revision ||
        claims.replaceStarted !== scope.replaceStarted || claims.reviewVersion !== scope.reviewVersion) return undefined;
    return preview.data.source;
  } catch (error) {
    if (error instanceof errors.JOSEError) return undefined;
    throw error;
  }
}
