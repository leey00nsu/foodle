import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { decodeJwt, decodeProtectedHeader, SignJWT } from "jose";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { migrateDatabase } from "../../scripts/migrate";

const password = "admin-integration-fixture-password";
const secret = "isolated-admin-integration-fixture-signing-key";
const databaseName = `foodle_admin_test_${randomUUID().replaceAll("-", "")}`;
const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;

let databaseCreated = false;
let database: Pool | undefined;
let directory: string | undefined;
let app: ChildProcess | undefined;
let appLogs = "";
let origin = "";

async function freePort(): Promise<number> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("No loopback port allocated"));
        return;
      }
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

async function stopApp() {
  const processToStop = app;
  if (!processToStop?.pid || processToStop.exitCode !== null || processToStop.signalCode !== null) return;

  const stopped = new Promise<void>((resolve) => processToStop.once("exit", () => resolve()));
  process.kill(-processToStop.pid, "SIGTERM");
  if (await Promise.race([stopped.then(() => false), setTimeout(5_000, true, { ref: false })])) {
    process.kill(-processToStop.pid, "SIGKILL");
    await stopped;
  }
}

async function startApp(configured = true) {
  const port = await freePort();
  origin = `http://127.0.0.1:${port}`;
  app = spawn(process.execPath, [
    "--import", join(directory!, "fake-openai.mjs"),
    join(process.cwd(), "node_modules/next/dist/bin/next"),
    "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port),
  ], {
    cwd: directory,
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      DATABASE_URL: databaseUrl.toString(),
      ADMIN_ORIGIN: origin,
      ADMIN_PASSWORD: configured ? password : "",
      ADMIN_SESSION_SECRET: secret,
      OPENAI_API_KEY: "isolated-admin-openai-key",
    },
  });
  for (const output of [app.stdout, app.stderr]) {
    output?.on("data", (chunk: Buffer) => { appLogs += chunk.toString(); });
  }

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline && app.exitCode === null && app.signalCode === null) {
    try {
      const response = await request("/api/admin/session");
      if (response.status === (configured ? 401 : 503)) return;
    } catch {
      // The test server may still be starting.
    }
    await setTimeout(150);
  }
  throw new Error(`Admin test server did not become ready.\n${appLogs}`);
}

function request(path: string, init?: RequestInit) {
  return fetch(origin + path, { ...init, redirect: "manual", signal: AbortSignal.timeout(12_000) });
}

function login(supplied = password, next = "/admin/puzzles", headers?: Record<string, string>) {
  return request("/api/admin/login", {
    method: "POST",
    headers: { Origin: origin, ...headers },
    body: new URLSearchParams({ password: supplied, next }),
  });
}

function session(cookie: string) {
  return request("/api/admin/session", { headers: { Cookie: cookie } });
}

function tokenFrom(cookie: string) {
  return cookie.slice(cookie.indexOf("=") + 1);
}

async function signedIn() {
  const response = await login();
  expect(response.status).toBe(303);
  const cookie = response.headers.get("set-cookie");
  expect(cookie).toMatch(/^foodle_admin_session=/);
  return cookie!.split(";", 1)[0];
}

function expectPrivate(response: Response) {
  expect(response.headers.get("cache-control")).toMatch(/\bno-store\b/);
  expect(response.headers.get("x-robots-tag")).toBe("noindex");
}

beforeAll(async () => {
  const admin = new Pool({ connectionString: adminUrl });
  try {
    await admin.query(`create database "${databaseName}"`);
    databaseCreated = true;
  } finally {
    await admin.end();
  }

  await migrateDatabase(databaseUrl.toString());
  database = new Pool({ connectionString: databaseUrl.toString() });
  directory = await mkdtemp(join(tmpdir(), "foodle-admin-http-"));
  await Promise.all(["src", "public", "package.json", "tsconfig.json", "next-env.d.ts", "next.config.ts"].map(
    (file) => cp(file, join(directory!, file), { recursive: true }),
  ));
  await symlink(join(process.cwd(), "node_modules"), join(directory, "node_modules"), "dir");
  await writeFile(join(directory, "fake-openai.mjs"), `
    const fetchActual = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.hostname !== "api.openai.com") return fetchActual(input, init);
      const body = JSON.parse(init.body);
      if (body.text.format.name !== "daily_food_menu_proposals") throw new Error("Unexpected generation request");
      const { requests } = JSON.parse(body.input);
      const entries = requests.map(({ date, menuName, category }) => ({
        date,
        menu: menuName === "허구의 요리" ? null : menuName
          ? { menuName, category: "vietnamese", aliases: ["Bánh xèo"] }
          : { menuName: "콩나물밥", category, aliases: ["Kongnamul-bap"] },
      }));
      return Promise.resolve(Response.json({
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ entries }) }] }],
      }));
    };
  `);
  await startApp();
});

beforeEach(async () => {
  await database!.query("truncate admin_sessions, admin_login_limits");
});

afterAll(async () => {
  await stopApp();
  await database?.end();
  if (directory) await rm(directory, { recursive: true, force: true });
  if (databaseCreated) {
    const admin = new Pool({ connectionString: adminUrl });
    try {
      await admin.query(`drop database "${databaseName}" with (force)`);
    } finally {
      await admin.end();
    }
  }
});

it("guards direct admin pages and API reads and preserves an admin URL", async () => {
  const robots = await request("/robots.txt");
  expect(robots.status).toBe(200);
  expect(robots.headers.get("content-type")).toMatch(/^text\/plain\b/);
  expect(await robots.text()).toMatch(/^Disallow: \/admin$/m);

  const api = await request("/api/admin/session");
  expect(api.status).toBe(401);
  expectPrivate(api);
  expect(await api.json()).toEqual({ error: { code: "ADMIN_SESSION_REQUIRED" } });
  expect((await request("/api/admin/logout", { method: "POST" })).status).toBe(401);

  const protectedPage = await request("/admin/puzzles?month=2027-01", {
    headers: { "x-foodle-admin-return-to": "/admin/monitoring" },
  });
  expectPrivate(protectedPage);
  expect(protectedPage.status).toBe(307);
  expect(protectedPage.headers.get("location")).toBe("/admin/login?next=%2Fadmin%2Fpuzzles%3Fmonth%3D2027-01");
  expect(await protectedPage.text()).not.toContain("월간 편성 화면을 준비 중입니다");

  const loginPage = await request("/admin/login");
  expectPrivate(loginPage);
  expect(await loginPage.text()).toContain("Foodle 관리자 로그인");
  const loginResponse = await login(password, "/admin/puzzles?month=2027-01&name=편성");
  expectPrivate(loginResponse);
  expect(loginResponse.headers.get("location")).toBe("/admin/puzzles?month=2027-01&name=%ED%8E%B8%EC%84%B1");
  const cookie = loginResponse.headers.get("set-cookie")!;
  expect(cookie).toMatch(/;\s*HttpOnly\b/i);
  expect(cookie).toMatch(/;\s*SameSite=Lax\b/i);
  expect(cookie).toMatch(/;\s*Max-Age=28800\b/i);
  expect(cookie).not.toMatch(/;\s*Domain=/i);
  const claims = decodeJwt(tokenFrom(cookie.split(";", 1)[0]));
  expect(claims.exp! - claims.iat!).toBe(28_800);
  const { rows } = await database!.query("select id, expires_at from admin_sessions");
  expect(rows).toEqual([{ id: claims.jti, expires_at: new Date(claims.exp! * 1000) }]);
  const authorized = await request("/admin/puzzles?month=2027-01", { headers: { Cookie: cookie.split(";", 1)[0] } });
  expect(authorized.status).toBe(200);
  expectPrivate(authorized);
  const calendarHtml = await authorized.text();
  expect(calendarHtml).toContain('aria-current="page"');
  expect(calendarHtml).toContain("2027년 1월");
  expect(calendarHtml).toContain('/admin/puzzles?month=2026-12');
  expect(calendarHtml).toContain('/admin/puzzles?month=2027-02');
});

it("protects name-only planning and requires a valid preview to save an AI recommendation", async () => {
  const path = "/api/admin/menu-planning";
  const date = "2090-03-01";
  const payload = { action: "saveDirect", date, revision: 0, menuName: "베트남 반쎄오" };
  const post = (body: object, cookie?: string, suppliedOrigin = origin) => request(path, {
    method: "POST",
    headers: { Origin: suppliedOrigin, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });

  expect((await post(payload)).status).toBe(401);
  const cookie = await signedIn();
  expect((await post(payload, cookie, "https://external.example")).status).toBe(403);
  expect((await post({ ...payload, sourceUrl: "https://recipes.example/dish" }, cookie)).status).toBe(400);
  const invalid = await post({ ...payload, menuName: "허구의 요리" }, cookie);
  expect(invalid.status).toBe(422);
  expectPrivate(invalid);
  expect((await database!.query("select revision from daily_menu_plans")).rows).toEqual([]);

  const saved = await post(payload, cookie);
  expect(saved.status).toBe(200);
  expectPrivate(saved);
  expect((await database!.query(`
    select menu_name, source->>'policy' as policy, source->>'category' as category, source->>'sourceUrl' as url
    from daily_menu_plan_revisions
  `)).rows).toEqual([{ menu_name: "베트남 반쎄오", policy: "llm-menu-v1", category: "vietnamese", url: null }]);
  const detail = await request(`/admin/puzzles/${date}`, { headers: { Cookie: cookie } });
  expect(detail.status).toBe(200);
  expectPrivate(detail);
  const html = await detail.text();
  expect(html).toContain("베트남 반쎄오");
  expect(html).toContain("<li>베트남</li>");
  expect(html).toContain('name="menuName"');
  expect(html).not.toContain('name="sourceUrl"');
  expect(html).not.toContain('name="category"');

  const scope = { date, revision: 1 };
  const response = await post({ ...scope, action: "recommend" }, cookie);
  expect(response.status).toBe(200);
  expectPrivate(response);
  const { recommendation } = await response.json();
  expect(recommendation).toEqual({ name: "콩나물밥", category: "korean", preview: expect.any(String) });
  const commit = { ...scope, action: "saveRecommendation", preview: recommendation.preview };
  const broken = commit.preview.replace(/^[^.]/, "!");
  const claims = decodeJwt(commit.preview);
  const now = Math.floor(Date.now() / 1000);
  const expired = await new SignJWT(claims)
    .setProtectedHeader({ ...decodeProtectedHeader(commit.preview), alg: "HS256" })
    .setIssuedAt(now - 301).setExpirationTime(now - 1).sign(new TextEncoder().encode(secret));
  for (const unverified of [
    { ...commit, preview: broken }, { ...commit, preview: expired },
    { ...commit, date: "2090-03-02" }, { ...commit, revision: 0 },
    { ...commit, replaceStarted: true }, { ...commit, reviewVersion: randomUUID() },
  ]) {
    expect(await (await post(unverified, cookie)).json()).toEqual({ error: { code: "preview_invalid" } });
  }
  expect(await (await post(commit, await signedIn())).json()).toEqual({ error: { code: "preview_invalid" } });
  expect((await database!.query("select revision from daily_menu_plans")).rows).toEqual([{ revision: 1 }]);
  expect((await post(commit, cookie)).status).toBe(200);
  expect(await (await post(commit, cookie)).json()).toEqual({ error: { code: "revision_conflict" } });
  expect((await database!.query("select menu_name from daily_menu_plan_revisions order by revision")).rows)
    .toEqual([{ menu_name: "베트남 반쎄오" }, { menu_name: "콩나물밥" }]);
  expect((await database!.query("select 1 from daily_puzzle_authoring")).rows).toEqual([]);

  const reviewPath = `/api/admin/puzzle-review?date=${date}`;
  const protectedReview = await request(reviewPath);
  expect(protectedReview.status).toBe(401);
  expectPrivate(protectedReview);
  const authorizedReview = await request(reviewPath, { headers: { Cookie: cookie } });
  expectPrivate(authorizedReview);
  expect(await authorizedReview.json()).toEqual({ combinations: [] });
});

it("confines post-login redirects to safe admin paths", async () => {
  const unsafe = [
    "https://example.invalid/admin/puzzles",
    "//example.invalid/admin/puzzles",
    "/admin\\..\\outside",
    "/admin/../outside",
    "/admin/%2e%2e/outside",
    "/admin/%2f%2fexample.invalid",
    "/admin/login?next=/outside",
    "/api/admin/session",
    "/admin/puzzles\r\nX-Extra: yes",
  ];

  for (const target of unsafe) {
    const response = await login(password, target);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/admin/puzzles");
  }
});

it("rejects tampered, expired and revoked sessions without returning protected API data", async () => {
  const cookie = await signedIn();
  const token = tokenFrom(cookie);
  const active = await session(cookie);
  expect(active.status).toBe(204);
  expectPrivate(active);
  const id = decodeJwt(token).jti;
  const expiredAt = Date.parse("2020-01-01T00:00:00Z") / 1000;
  const expired = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("foodle").setAudience("foodle-admin").setJti(id!)
    .setIssuedAt(expiredAt - 28_800).setExpirationTime(expiredAt)
    .sign(new TextEncoder().encode(secret));
  expect((await session(`foodle_admin_session=${expired}`)).status).toBe(401);
  const [protectedHeader, payload, signature] = token.split(".");
  const changedSignature = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
  expect((await session(`foodle_admin_session=${protectedHeader}.${payload}.${changedSignature}`)).status).toBe(401);

  const logout = await request("/api/admin/logout", { method: "POST", headers: { Origin: origin, Cookie: cookie } });
  expect(logout.status).toBe(303);
  expectPrivate(logout);
  expect(logout.headers.get("location")).toBe("/admin/login");
  expect(logout.headers.get("set-cookie")).toMatch(/^foodle_admin_session=;.*Max-Age=0/i);
  expect((await database!.query("select id from admin_sessions")).rows).toEqual([]);
  const replay = await session(cookie);
  expect(replay.status).toBe(401);
  expectPrivate(replay);
  expect((await request("/admin/puzzles", { headers: { Cookie: cookie } })).status).toBe(307);

  const publicApi = await request("/api/puzzles/today", { headers: { Cookie: cookie } });
  expect(publicApi.status).toBe(200);
  const publicBody = await publicApi.text();
  for (const value of [password, secret, token]) {
    expect(publicBody).not.toContain(value);
    expect(appLogs).not.toContain(value);
  }
});

it("enforces configured Origin on login and authenticated mutations", async () => {
  const foreign = { Origin: "https://example.invalid", "X-Forwarded-Host": "example.invalid", "X-Forwarded-Proto": "https" };
  expect((await login(password, "/admin/puzzles", foreign)).status).toBe(403);
  expect((await request("/api/admin/login", {
    method: "POST", body: new URLSearchParams({ password }),
  })).status).toBe(403);
  expect((await database!.query("select scope from admin_login_limits")).rows).toEqual([]);
  expect((await database!.query("select id from admin_sessions")).rows).toEqual([]);

  const cookie = await signedIn();
  const invalidHeaders: Record<string, string>[] = [foreign, { Origin: "null" }, {}];
  for (const headers of invalidHeaders) {
    const logout = await request("/api/admin/logout", { method: "POST", headers: { ...headers, Cookie: cookie } });
    expect(logout.status).toBe(403);
    expectPrivate(logout);
  }
  expect((await session(cookie)).status).toBe(204);
  expect((await database!.query("select id from admin_sessions")).rows).toHaveLength(1);
});

it("records failed attempts and atomically limits concurrent requests despite varying forwarded IPs", async () => {
  const attempts = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    login("wrong-password", "/admin/puzzles", { "X-Forwarded-For": `203.0.113.${i + 1}` }),
  ));
  expect(attempts.filter((response) => response.status === 401)).toHaveLength(10);
  expect(attempts.filter((response) => response.status === 429)).toHaveLength(2);
  const blocked = await login();
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  expectPrivate(blocked);
  expect((await database!.query("select attempts from admin_login_limits")).rows).toEqual([{ attempts: 10 }]);
  expect((await database!.query("select id from admin_sessions")).rows).toEqual([]);

  await database!.query("update admin_login_limits set resets_at = '2000-01-01T00:00:00Z'");
  expect((await login()).status).toBe(303);
  expect((await database!.query("select attempts from admin_login_limits")).rows).toEqual([{ attempts: 1 }]);
});

it("blocks access with missing operator configuration even when a valid session exists", async () => {
  const cookie = await signedIn();
  await stopApp();
  await startApp(false);
  const unavailable = await session(cookie);
  expect(unavailable.status).toBe(503);
  expectPrivate(unavailable);
  expect((await login()).status).toBe(503);
  expect((await request("/admin/puzzles", { headers: { Cookie: cookie } })).status).toBe(307);
  expect((await database!.query("select id from admin_sessions")).rows).toHaveLength(1);
  expect((await database!.query("select attempts from admin_login_limits")).rows).toEqual([{ attempts: 1 }]);
});
