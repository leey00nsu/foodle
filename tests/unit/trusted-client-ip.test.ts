import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { verifiedClientIp } from "@/server/rate-limit/client-ip";

const edgeSecret = "isolated-client-ip-unit-test-edge-secret";
const rateLimitKey = "isolated-client-ip-unit-test-rate-secret";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FOODLE_TRUSTED_EDGE_SECRET", edgeSecret);
  vi.stubEnv("FOODLE_RATE_LIMIT_SECRET", rateLimitKey);
});

afterEach(() => vi.unstubAllEnvs());

function headers(ip: string) {
  return new Headers({
    "X-Foodle-Edge-Auth": edgeSecret,
    "CF-Connecting-IP": ip,
    "X-Forwarded-For": "198.51.100.101",
    "X-Real-IP": "198.51.100.102",
  });
}

it.each([
  ["192.0.2.8", "192.0.2.8"],
  ["::ffff:192.0.2.8", "192.0.2.8"],
  ["0:0:0:0:0:FFFF:C000:0208", "192.0.2.8"],
  ["2001:0DB8:0:0:0:0:0:0001", "2001:db8::1"],
  ["2001:db8::1", "2001:db8::1"],
])("canonicalizes %s to %s after verifying the edge credential", (supplied, ip) => {
  expect(verifiedClientIp(headers(supplied))).toEqual({ status: "verified", ip, rateLimitKey });
});

it.each([
  "", "192.0.2.8, 192.0.2.8", "192.0.002.8", "192.0.2.8:443", "[2001:db8::1]",
  "fe80::1%eth0", "192.0.2.8 198.51.100.10", "192.0.2.8/32",
])("rejects invalid client IP %j", (ip) => {
  expect(verifiedClientIp(headers(ip))).toEqual({ status: "forbidden" });
});

it.each([
  ["X-Foodle-Edge-Auth", null],
  ["X-Foodle-Edge-Auth", "forged"],
  ["X-Foodle-Edge-Auth", edgeSecret + "," + edgeSecret],
  ["CF-Connecting-IP", null],
  ["CF-Worker", ""],
  ["CF-Worker", "worker.example"],
])("rejects %s with value %j", (name, value) => {
  const incoming = headers("192.0.2.8");
  if (value === null) incoming.delete(name);
  else incoming.set(name, value);
  expect(verifiedClientIp(incoming)).toEqual({ status: "forbidden" });
});

it.each([
  ["", ""], ["", rateLimitKey], [edgeSecret, ""], ["short", rateLimitKey],
  [edgeSecret, "short"], [edgeSecret, edgeSecret], [edgeSecret + ",", rateLimitKey],
  [edgeSecret, rateLimitKey + "\n"],
])("requires two independent, valid production keys", (edge, rate) => {
  vi.stubEnv("FOODLE_TRUSTED_EDGE_SECRET", edge);
  vi.stubEnv("FOODLE_RATE_LIMIT_SECRET", rate);
  expect(verifiedClientIp(headers("192.0.2.8"))).toEqual({ status: "unavailable" });
});

it("uses the fixed loopback only in development with both secrets absent", () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("FOODLE_TRUSTED_EDGE_SECRET", "");
  expect(verifiedClientIp(headers("192.0.2.8"))).toEqual({ status: "unavailable" });

  vi.stubEnv("FOODLE_RATE_LIMIT_SECRET", "");
  const incoming = headers("192.0.2.8");
  incoming.set("CF-Worker", "worker.example");
  expect(verifiedClientIp(incoming)).toMatchObject({ status: "verified", ip: "127.0.0.1" });
  expect(verifiedClientIp(new Headers())).toEqual(verifiedClientIp(incoming));
});
