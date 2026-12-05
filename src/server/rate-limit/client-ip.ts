import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const EDGE_AUTH_HEADER = "X-Foodle-Edge-Auth";
const MIN_RATE_LIMIT_CREDENTIAL_LENGTH = 32;
const LOOPBACK_IP = "127.0.0.1";
const LOCAL_RATE_LIMIT_KEY = "foodle-local-loopback-rate-limit-key";

function validSecret(value: string): boolean {
  return value.length >= MIN_RATE_LIMIT_CREDENTIAL_LENGTH && !/[^\x21-\x2b\x2d-\x7e]/.test(value);
}

function normalizeIp(value: string): string | null {
  const version = isIP(value);
  if (version === 4) return value;
  if (version !== 6 || value.includes("%")) return null;

  const canonical = URL.parse(`http://[${value}]`)?.hostname.slice(1, -1);
  if (!canonical) return null;
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (!mapped) return canonical;

  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

export function verifiedClientIp(headers: Headers) {
  const edgeSecret = process.env.FOODLE_TRUSTED_EDGE_SECRET ?? "";
  const rateLimitKey = process.env.FOODLE_RATE_LIMIT_SECRET ?? "";
  if (process.env.NODE_ENV === "development" && !edgeSecret && !rateLimitKey) {
    return { status: "verified", ip: LOOPBACK_IP, rateLimitKey: LOCAL_RATE_LIMIT_KEY } as const;
  }
  if (!validSecret(edgeSecret) || !validSecret(rateLimitKey) || edgeSecret === rateLimitKey) {
    return { status: "unavailable" } as const;
  }

  const credential = headers.get(EDGE_AUTH_HEADER);
  if (
    !credential || credential.includes(",") ||
    !timingSafeEqual(createHash("sha256").update(credential).digest(), createHash("sha256").update(edgeSecret).digest()) ||
    headers.has("CF-Worker")
  ) {
    return { status: "forbidden" } as const;
  }

  const ip = normalizeIp(headers.get("CF-Connecting-IP") ?? "");
  return ip ? { status: "verified", ip, rateLimitKey } as const : { status: "forbidden" } as const;
}
