import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { cp, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { decodeJwt, decodeProtectedHeader, SignJWT } from "jose";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { migrateDatabase } from "../../scripts/migrate";
import { fixturePublicData, fixtureRecipe } from "../../scripts/seed-data";

const password = "admin-integration-fixture-password";
const secret = "isolated-admin-integration-fixture-signing-key";
const edgeSecret = "isolated-admin-integration-fixture-edge-key";
const rateLimitKey = "isolated-admin-integration-fixture-rate-key";
const clientIp = "203.0.113.17";
const databaseName = `foodle_admin_test_${randomUUID().replaceAll("-", "")}`;
const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const appDatabaseUrl = new URL(databaseUrl);
appDatabaseUrl.searchParams.set("application_name", "foodle-admin-http");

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

async function startApp({
  configured = true,
  edge = edgeSecret,
  rate = rateLimitKey,
} = {}) {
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
      DATABASE_URL: appDatabaseUrl.toString(),
      ADMIN_ORIGIN: origin,
      ADMIN_PASSWORD: configured ? password : "",
      ADMIN_SESSION_SECRET: secret,
      FOODLE_TRUSTED_EDGE_SECRET: edge,
      FOODLE_RATE_LIMIT_SECRET: rate,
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

function edgeHeaders(ip = clientIp) {
  return { "X-Foodle-Edge-Auth": edgeSecret, "CF-Connecting-IP": ip };
}

function login(supplied = password, next = "/admin/puzzles", headers?: Record<string, string>) {
  return request("/api/admin/login", {
    method: "POST",
    headers: { Origin: origin, ...edgeHeaders(), ...headers },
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
          ? { menuName, category: "vietnamese", menuNameEn: "Bánh xèo" }
          : { menuName: "콩나물밥", category, menuNameEn: "Kongnamul-bap" },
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
  await database!.query("truncate admin_sessions, admin_login_limits, request_rate_limits");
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

const publicPages = [
  ["/", "/en", "푸들(Foodle) | 매일 푸는 요리 추리 게임", "Foodle | Daily Cooking Puzzle"],
  ["/play", "/en/play", "오늘의 요리 | Foodle", "Today's Dish | Foodle"],
  ["/play/result", "/en/play/result", "플레이 결과 | Foodle", "Play Results | Foodle"],
  ["/records", "/en/records", "나의 셰프 기록 | Foodle", "My Chef Records | Foodle"],
  ["/cookbook", "/en/cookbook", "나의 요리 도감 | Foodle", "My Cookbook | Foodle"],
] as const;

it.each(publicPages)("renders both URL locales for %s", async (ko, en, koTitle, enTitle) => {
  for (const { path, title, locale, otherLocale, openGraphLocale } of [
    { path: ko, title: koTitle, locale: "ko", otherLocale: "en", openGraphLocale: "ko_KR" },
    { path: en, title: enTitle, locale: "en", otherLocale: "ko", openGraphLocale: "en_US" },
  ]) {
    const response = await request(path + "?from=smoke", {
      headers: { "Accept-Language": otherLocale, Cookie: `NEXT_LOCALE=${otherLocale}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    const html = await response.text();
    expect(html).toContain(`<html lang="${locale}"`);
    expect(html).toContain(`<title>${title.replaceAll("'", "&#x27;")}</title>`);
    expect(html).toContain(`<meta property="og:locale" content="${openGraphLocale}"`);
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    const koreanAlternate = html.match(/<link rel="alternate" hrefLang="ko" href="([^"]+)"/)?.[1];
    const englishAlternate = html.match(/<link rel="alternate" hrefLang="en" href="([^"]+)"/)?.[1];
    expect(new URL(canonical ?? "").href).toBe(new URL(path, "https://foodle.code-orangutan.site").href);
    expect(new URL(koreanAlternate ?? "").href).toBe(new URL(ko, "https://foodle.code-orangutan.site").href);
    expect(new URL(englishAlternate ?? "").href).toBe(new URL(en, "https://foodle.code-orangutan.site").href);
    const home = locale === "ko" ? "/" : "/en";
    expect(html).toMatch(new RegExp(`<a [^>]*href="${home}"`));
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

it("renders the Korean admin date detail with a stored recipe outside the public locale provider", async () => {
  const date = "2000-01-03";
  await database!.query(`
    insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
      internal_menu_name, menu_name, menu_name_en, generation_prompt, generation_seed)
    values ($1, 'published', '/fixture-target.svg', $2, $3, 'fixture-beef-bibimbap', $4, 'Beef Bibimbap', 'fixture', 1)
  `, [date, fixturePublicData, fixtureRecipe, fixtureRecipe.title]);
  try {
    const cookie = await signedIn();
    const response = await request(`/admin/puzzles/${date}`, { headers: { Cookie: cookie, "Accept-Language": "en" } });
    expect(response.status).toBe(200);
    expectPrivate(response);
    const html = await response.text();
    expect(html).toContain('<html lang="ko"');
    expect(html).toContain("오늘의 요리 레시피");
    expect(html).toContain(fixtureRecipe.slots[0].optionLabel);
  } finally {
    await database!.query("delete from daily_puzzles where puzzle_date = $1", [date]);
  }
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
    select menu_name, menu_name_en, source->>'policy' as policy, source->>'category' as category, source->>'sourceUrl' as url
    from daily_menu_plan_revisions
  `)).rows).toEqual([{ menu_name: "베트남 반쎄오", menu_name_en: "Bánh xèo", policy: "llm-menu-v1", category: "vietnamese", url: null }]);
  const detail = await request(`/admin/puzzles/${date}`, { headers: { Cookie: cookie } });
  expect(detail.status).toBe(200);
  expectPrivate(detail);
  const html = await detail.text();
  expect(html).toContain("베트남 반쎄오");
  expect(html).toContain("<li>베트남</li>");
  expect(html).toContain("Bánh xèo");
  expect(html).toContain('name="menuName"');
  expect(html).not.toContain('name="sourceUrl"');
  expect(html).not.toContain('name="category"');

  const scope = { date, revision: 1 };
  const response = await post({ ...scope, action: "recommend" }, cookie);
  expect(response.status).toBe(200);
  expectPrivate(response);
  const { recommendation } = await response.json();
  expect(recommendation).toEqual({ name: "콩나물밥", nameEn: "Kongnamul-bap", category: "korean", preview: expect.any(String) });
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

it("renders the quality failure reason only for a protected admin session", async () => {
  const date = "2090-04-17";
  const reason = "정답이 없는 사진에서 메뉴의 고정 토핑이 보이지 않습니다.";
  const visualReview = { stage: "preview", attempt: 1, rejection: {
    attempt: 1, verdict: { passed: false, reason, correction: "Restore the fixed topping.", images: [] }, images: [],
  } };
  await database!.query(`
    insert into daily_puzzle_authoring (
      puzzle_date, status, openai_model, generation_model, generation_seed, generation_output, deadline_at, failure, visual_review
    ) values ($1, 'failed', 'test-reviewer', 'test-generator', 1, '{}', now(), 'visual_quality_failed', $2)
  `, [date, visualReview]);
  try {
    const path = `/api/admin/puzzle-review?date=${date}`;
    const unauthenticated = await request(path);
    expect(unauthenticated.status).toBe(401);
    expectPrivate(unauthenticated);
    expect(await unauthenticated.text()).not.toContain(reason);

    const headers = { Cookie: await signedIn() };
    const authorized = await request(path, { headers });
    expectPrivate(authorized);
    expect(await authorized.json()).toEqual({ combinations: [], failure: "visual_quality_failed", visualReviewReason: reason });
    const page = await request(`/admin/puzzles/${date}`, { headers });
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain(reason);
    expect(html).toContain("자동 보정 후에도 대표 이미지가 품질 검수를 통과하지 못했습니다.");
  } finally {
    await database!.query("delete from daily_puzzle_authoring where puzzle_date = $1", [date]);
  }
});

it("separates a published warning from the displaced review and exposes only admin diagnostics", async () => {
  const date = "2000-04-17";
  const path = `/api/admin/puzzle-review?date=${date}&view=diagnostics`;
  const detail = `/admin/puzzles/${date}`;
  const calendar = "/admin/puzzles?month=2000-04";
  const warning = "접시 가장자리의 고명은 추리에 영향을 주지 않습니다.";
  const originalMenu = "원래 깐풍기";
  const privateMarker = "excluded-provider-receipt";
  const rejection = (attempt: number, reason: string) => ({
    attempt, verdict: { reason, correction: "재료 간격을 넓히세요." }, snapshot: { generation: { imageBatchSubmitKey: privateMarker } },
  });
  const approved = {
    stage: "remainder", attempt: 0, verdict: { passed: true, reason: warning, assessment: { grade: "WARNING" } },
    preview: { body: privateMarker },
  };
  const displaced = {
    failure: "visual_quality_failed", leaseToken: privateMarker,
    visualReview: { stage: "preview", attempt: 1, priorRejections: [rejection(0, "원본 단서 누락")],
      rejection: rejection(1, "보정 후에도 단서 누락"), reassessment: { reason: "unresolved", candidates: [] } },
  };
  try {
    await database!.query(`
      with published as (
        insert into daily_puzzles (puzzle_date, status, target_image_url, public_data, answer_recipe,
          internal_menu_name, menu_name, menu_name_en, generation_prompt, generation_seed)
        values ($1, 'published', '/fixture-target.svg', $2, $3, 'fixture', $4, 'Beef Bibimbap', 'fixture', 1)
        returning id, puzzle_date
      )
      insert into daily_puzzle_authoring (puzzle_date, puzzle_id, status, auto_published_at, openai_model,
        generation_model, generation_seed, generation_output, deadline_at, recipe, start_body, provider_request_id, visual_review)
      select puzzle_date, id, 'published', now(), 'test', 'test', 1, '{}', now(), '{}', $5, $5, $6 from published
    `, [date, fixturePublicData, fixtureRecipe, fixtureRecipe.title, privateMarker, approved]);
    const headers = { Cookie: await signedIn() };
    const first = await request(path, { headers });
    expectPrivate(first);
    expect(await first.json()).toMatchObject({
      puzzleStatus: "published", failure: null, quality: { grade: "WARNING", reason: warning }, fallback: null,
    });
    await database!.query(`
      insert into daily_puzzle_fallbacks (puzzle_date, reason, detected_at, shortage_at, assigned_at,
        original_menu, original_job, final_menu) values ($1, 'pending', now(), now(), now(), $2, $3, $4)
    `, [date, { menuName: originalMenu }, displaced, { menuName: fixtureRecipe.title }]);

    for (const target of [path, detail, calendar, "/api/puzzles/today"]) {
      const denied = await request(target);
      expect(denied.status).toBe(target === path ? 401 : target === "/api/puzzles/today" ? 200 : 307);
      if (target !== "/api/puzzles/today") expectPrivate(denied);
      expect(await denied.text()).not.toMatch(/고명은|원래 깐풍기|단서 누락|현재 예비 재고|originalQuality|stock/);
    }
    const result = await (await request(path, { headers })).json();
    expect(result).toMatchObject({
      puzzleStatus: "published", quality: { grade: "WARNING", reason: warning },
      fallback: { reason: "pending", originalMenu, finalMenu: fixtureRecipe.title, assignedAt: expect.any(String),
        originalFailure: "visual_quality_failed", originalQuality: { grade: "REWORK", reassessment: "unresolved",
          rejections: [{ attempt: 0, reason: "원본 단서 누락" }, { attempt: 1, reason: "보정 후에도 단서 누락" }] } },
    });
    expect(JSON.stringify(result)).not.toMatch(/excluded-provider-receipt|snapshot|generationId|combinations|answerRecipe/);
    for (const target of [calendar, detail]) {
      const response = await request(target, { headers });
      expectPrivate(response);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain("공개");
      expect(html).toContain("예비 대체");
      expect(html).toContain("경고");
      expect(html).not.toContain(privateMarker);
      if (target === detail) {
        for (const text of [warning, originalMenu, fixtureRecipe.title, "원본 단서 누락", "보정 후에도 단서 누락",
          "결함 미해소", "재료 간격을 넓히세요.", "예비 부족", "출제가 진행 중이었습니다."]) expect(html).toContain(text);
      }
    }
  } finally {
    await database!.query("delete from daily_puzzle_fallbacks where puzzle_date = $1", [date]);
    await database!.query("delete from daily_puzzle_authoring where puzzle_date = $1", [date]);
    await database!.query("delete from daily_puzzles where puzzle_date = $1", [date]);
  }
});

it("counts live stock once and keeps a pending reservation distinct from shortage, assignment and hold", async () => {
  const date = "2090-05-01";
  const path = `/api/admin/puzzle-review?date=${date}&view=diagnostics`;
  const headers = { Cookie: await signedIn() };
  const read = async () => (await request(path, { headers })).json();
  const page = async () => (await request(`/admin/puzzles/${date}`, { headers })).text();
  try {
    await database!.query(`insert into daily_puzzle_authoring (puzzle_date, openai_model, generation_model,
      generation_seed, generation_output, deadline_at, image_mode, visual_review)
      values ($1, 'test', 'test', 1, '{}', now(), 'precomputed-combinations-v1', '{"stage":"preview","attempt":1}')`, [date]);
    await database!.query(`insert into daily_puzzle_fallbacks (puzzle_date, reason, detected_at, shortage_at)
      values ($1, 'deadline', now(), now())`, [date]);
    await database!.query(`update puzzle_reserves set state = 'preparing', submission_date = current_date,
      failures = 2, failure = 'leesfield_request', retry_at = now() where slot = 1`);
    expect(await read()).toMatchObject({
      quality: { grade: "PENDING" }, fallback: { reason: "deadline", reserved: false, shortageAt: expect.any(String) },
      stock: { available: 0, reserved: 0, preparing: 1, empty: 2, issues: [{ failures: 2, failure: "leesfield_request" }] },
    });
    const shortage = await page();
    for (const text of ["예비 부족", "보정본 검수 대기", "출제 작업 기한이 지났습니다.", "보충 연속 실패"]) {
      expect(shortage).toContain(text);
    }
    await database!.query(`update puzzle_reserves set state = 'ready', submission_date = current_date, ready_at = now(),
      snapshot = '{"private":"reserve-secret"}', reserved_for = case when slot = 2 then $1::date end where slot in (2,3)`, [date]);
    await database!.query("update daily_puzzle_fallbacks set reserved_at = now() where puzzle_date = $1", [date]);
    const pending = await read();
    expect(pending).toMatchObject({
      fallback: { reserved: true, assignedAt: null, finalMenu: null },
      stock: { available: 1, reserved: 1, preparing: 1, empty: 0 },
    });
    expect(JSON.stringify(pending)).not.toContain("reserve-secret");
    expect(await page()).toContain("예비 예약");
    const hold = await request("/api/admin/puzzle-review", {
      method: "POST", headers: { ...headers, Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ date, action: "hold", version: null }),
    });
    expect(hold.status).toBe(200);
    expect(await read()).toMatchObject({
      held: true, fallback: { reserved: false, reservedAt: expect.any(String), assignedAt: null },
      stock: { available: 2, reserved: 0 },
    });
    const held = await page();
    expect(held).toContain("검수 보류");
    expect(held).not.toContain("예비 예약");
  } finally {
    await database!.query("delete from daily_puzzle_reviews where puzzle_date = $1", [date]);
    await database!.query("delete from daily_puzzle_fallbacks where puzzle_date = $1", [date]);
    await database!.query("delete from daily_puzzle_authoring where puzzle_date = $1", [date]);
    await database!.query(`update puzzle_reserves set state = 'empty', submission_date = null, snapshot = null,
      ready_at = null, reserved_for = null, failures = 0, failure = null, retry_at = null`);
  }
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
  for (const value of [password, secret, token, edgeSecret, rateLimitKey, clientIp]) {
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
  expect((await database!.query("select scope from request_rate_limits")).rows).toEqual([]);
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

it("counts successful, malformed and failed submissions against a shared limit for one verified IP", async () => {
  const cookie = await signedIn();
  const malformed = await request("/api/admin/login", {
    method: "POST",
    headers: { Origin: origin, ...edgeHeaders() },
    body: "invalid form type",
  });
  expect(malformed.status).toBe(401);

  const attempts = await Promise.all(Array.from({ length: 10 }, (_, i) =>
    login("wrong-password", "/admin/puzzles", {
      ...edgeHeaders(i % 2 === 0 ? clientIp : `::ffff:${clientIp}`),
      "X-Forwarded-For": `198.51.100.${i + 1}`,
      "X-Real-IP": `192.0.2.${i + 1}`,
    }),
  ));
  expect(attempts.filter((response) => response.status === 401)).toHaveLength(8);
  expect(attempts.filter((response) => response.status === 429)).toHaveLength(2);
  const { rows: [window] } = await database!.query("select attempts, expires_at from request_rate_limits");
  expect(window.attempts).toBe(10);

  const blocked = await login();
  expect(blocked.status).toBe(429);
  expect(await blocked.json()).toEqual({ error: { code: "ADMIN_LOGIN_LIMIT" } });
  expect(blocked.headers.get("set-cookie")).toBeNull();
  expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(Number(blocked.headers.get("retry-after"))).toBeLessThanOrEqual(900);
  expectPrivate(blocked);
  expect((await database!.query("select attempts, expires_at from request_rate_limits")).rows).toEqual([window]);
  expect((await database!.query("select * from admin_login_limits")).rows).toEqual([]);
  expect((await database!.query("select id from admin_sessions")).rows).toHaveLength(1);
  expect((await session(cookie)).status).toBe(204);

  const html = await login(password, "/admin/puzzles", { Accept: "text/html" });
  expect(html.status).toBe(303);
  expect(html.headers.get("location")).toBe("/admin/login?error=rate");
  expect(Number(html.headers.get("retry-after"))).toBeGreaterThan(0);
  expect(html.headers.get("set-cookie")).toBeNull();
  const loginPage = await request(html.headers.get("location")!);
  expect(await loginPage.text()).toContain("로그인 시도 한도에 도달했습니다. 잠시 후 다시 시도하세요.");

  const other = await login(password, "/admin/puzzles", edgeHeaders("2001:db8::1"));
  expect(other.status).toBe(303);
  expect(other.headers.get("set-cookie")).toMatch(/^foodle_admin_session=/);
  expect((await database!.query("select attempts from request_rate_limits order by attempts")).rows)
    .toEqual([{ attempts: 1 }, { attempts: 10 }]);
});

it("rejects absent, forged, ambiguous, and Worker headers without consuming a bucket or creating a session", async () => {
  const invalidHeaders: Record<string, string>[] = [
    {},
    { "CF-Connecting-IP": clientIp, "X-Foodle-Edge-Auth": "forged" },
    { "X-Foodle-Edge-Auth": edgeSecret, "X-Forwarded-For": clientIp, "X-Real-IP": clientIp },
    edgeHeaders("not-an-ip"),
    edgeHeaders(`${clientIp}, ${clientIp}`),
    { ...edgeHeaders(), "CF-Worker": "worker.example" },
  ];
  for (const headers of invalidHeaders) {
    const response = await request("/api/admin/login", {
      method: "POST",
      headers: { Origin: origin, ...headers },
      body: new URLSearchParams({ password }),
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
    expectPrivate(response);
    expect(await response.json()).toEqual({ error: { code: "ADMIN_EDGE_FORBIDDEN" } });
  }

  for (const [name, value] of Object.entries(edgeHeaders())) {
    const response = await new Promise<{ status?: number; cookie?: string[] }>((resolve, reject) => {
      const form = new URLSearchParams({ password }).toString();
      const incoming = httpRequest(origin + "/api/admin/login", {
        method: "POST",
        signal: AbortSignal.timeout(12_000),
        headers: [
          "Host", new URL(origin).host, "Origin", origin, "Content-Type", "application/x-www-form-urlencoded",
          "Content-Length", String(Buffer.byteLength(form)),
          ...Object.entries(edgeHeaders()).flat(), name, value,
        ],
      }, (res) => {
        res.resume();
        resolve({ status: res.statusCode, cookie: res.headers["set-cookie"] });
      });
      incoming.on("error", reject);
      incoming.end(form);
    });
    expect(response).toEqual({ status: 403, cookie: undefined });
  }

  expect((await database!.query("select * from request_rate_limits")).rows).toEqual([]);
  expect((await database!.query("select id from admin_sessions")).rows).toEqual([]);
});

it("admits login through a loopback proxy that sets the trusted headers", async () => {
  const port = await freePort();
  const edge = createHttpServer((incoming, outgoing) => {
    const upstream = httpRequest(origin + "/api/admin/login", {
      method: "POST",
      headers: {
        ...incoming.headers,
        "x-foodle-edge-auth": edgeSecret,
        "cf-connecting-ip": clientIp,
      },
    }, (response) => {
      outgoing.writeHead(response.statusCode!, response.headers);
      response.pipe(outgoing);
    });
    upstream.on("error", () => outgoing.writeHead(502).end());
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    edge.once("error", reject);
    edge.listen(port, "127.0.0.1", resolve);
  });
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
      method: "POST",
      headers: { Origin: origin, "X-Foodle-Edge-Auth": "caller-value", "CF-Connecting-IP": "192.0.2.99" },
      body: new URLSearchParams({ password }),
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
    });
    expect(response.status).toBe(303);
    const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
    expect(cookie).toMatch(/^foodle_admin_session=/);
    expect((await session(cookie!)).status).toBe(204);
    expect((await database!.query("select attempts from request_rate_limits")).rows).toEqual([{ attempts: 1 }]);
  } finally {
    await new Promise<void>((resolve, reject) => edge.close((error) => error ? reject(error) : resolve()));
  }
});

it("fails closed if the counter table is unavailable", async () => {
  await database!.query("alter table request_rate_limits rename to unavailable_request_rate_limits");
  try {
    const response = await login();
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expectPrivate(response);
    expect(await response.json()).toEqual({ error: { code: "ADMIN_UNAVAILABLE" } });
    expect((await database!.query("select * from unavailable_request_rate_limits")).rows).toEqual([]);
    expect((await database!.query("select id from admin_sessions")).rows).toEqual([]);
  } finally {
    await database!.query("alter table unavailable_request_rate_limits rename to request_rate_limits");
  }
});

it("fails closed when the admission table remains locked", async () => {
  const blocker = await database!.connect();
  try {
    await blocker.query("begin");
    await blocker.query("lock table request_rate_limits in exclusive mode");

    const response = await login();
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expectPrivate(response);
    expect(await response.json()).toEqual({ error: { code: "ADMIN_UNAVAILABLE" } });
    expect((await blocker.query("select id from admin_sessions")).rows).toEqual([]);
    expect((await blocker.query("select attempts from request_rate_limits")).rows).toEqual([]);
  } finally {
    await blocker.query("rollback").finally(() => blocker.release());
  }
  await signedIn();
});

it("returns an unavailable response after losing its PostgreSQL connections", async () => {
  await signedIn();
  const admin = new Pool({ connectionString: adminUrl });
  try {
    await admin.query(`alter database "${databaseName}" allow_connections false`);
    await admin.query(`
      select pg_terminate_backend(pid) from pg_stat_activity
      where datname = $1 and application_name = 'foodle-admin-http'
    `, [databaseName]);
    const response = await login();
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.json()).toEqual({ error: { code: "ADMIN_UNAVAILABLE" } });
  } finally {
    try {
      await admin.query(`alter database "${databaseName}" allow_connections true`);
    } finally {
      await admin.end();
    }
  }
  expect((await database!.query("select id from admin_sessions")).rows).toHaveLength(1);
  expect((await database!.query("select attempts from request_rate_limits")).rows).toEqual([{ attempts: 1 }]);
});

it("fails closed with partial edge configuration", async () => {
  await stopApp();
  await startApp({ rate: "" });
  try {
    const response = await login();
    expect(response.status).toBe(503);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await response.json()).toEqual({ error: { code: "ADMIN_UNAVAILABLE" } });
    expect((await database!.query("select * from request_rate_limits")).rows).toEqual([]);
    expect((await database!.query("select id from admin_sessions")).rows).toEqual([]);
  } finally {
    await stopApp();
    await startApp();
  }
});

it("blocks access with missing operator configuration even when a valid session exists", async () => {
  const cookie = await signedIn();
  await stopApp();
  await startApp({ configured: false });
  const unavailable = await session(cookie);
  expect(unavailable.status).toBe(503);
  expectPrivate(unavailable);
  expect((await login()).status).toBe(503);
  expect((await request("/admin/puzzles", { headers: { Cookie: cookie } })).status).toBe(307);
  expect((await database!.query("select id from admin_sessions")).rows).toHaveLength(1);
  expect((await database!.query("select attempts from request_rate_limits")).rows).toEqual([{ attempts: 1 }]);
});
