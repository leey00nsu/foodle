import { randomUUID } from "node:crypto";

import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { migrateDatabase } from "../../scripts/migrate";
import {
  advancePuzzleAuthoring, autoPublishPuzzleAuthoring, inspectPuzzleAuthoringStatus, recordPuzzleReadiness,
} from "@/server/authoring/authoring-service";
import type { BlueprintRecipeSource } from "@/server/authoring/blueprint-recipe-sources";
import { createLlmMenuSource, type LlmMenuRequest } from "@/server/authoring/llm-menu-source";
import { runDailyPuzzleWorker } from "@/server/authoring/daily-puzzle-worker";
import {
  catalogMenu, commitMenuSelection, fillMenuPlanningHorizon, getDateMenuPlanning, getMenuCalendar, proposeMenuEdit,
} from "@/server/authoring/menu-planning";
import { readMenuReservations } from "@/server/authoring/menu-reservation";
import { OpenAIRecipeClient } from "@/server/authoring/openai-recipe";
import { STATIC_INGREDIENT_CATALOG_V2_VERSION } from "@/server/authoring/static-ingredient-catalog";
import { createDatabase } from "@/server/db/client";
import { LEGACY_DAILY_IMAGE_OUTPUT } from "@/server/generation/image-profile";
import { addCalendarDays } from "@/shared/lib/calendar-date";
import { completedRecipe } from "../fixtures/authored-puzzle";

const adminUrl = process.env.FOODLE_INTEGRATION_ADMIN_URL ??
  "postgresql://foodle:foodle@127.0.0.1:55432/postgres";
const databaseName = `foodle_menu_test_${randomUUID().replaceAll("-", "")}`;
const databaseUrl = new URL(adminUrl);
databaseUrl.pathname = `/${databaseName}`;
const admin = new Pool({ connectionString: adminUrl });
const { db, pool } = createDatabase(databaseUrl.toString());
const date = "2032-03-01";
const preparation = new Date("2032-02-29T01:00:00Z");
const selected = catalogMenu("Young Chow Fried Rice")!;
const directUrl = "https://recipes.example/new";

beforeAll(async () => {
  await admin.query(`create database "${databaseName}"`);
  await migrateDatabase(databaseUrl.toString());
});

beforeEach(async () => {
  vi.stubEnv("OPENAI_API_KEY", "menu-test-key");
  vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", undefined);
  await pool.query("truncate daily_menu_plans, daily_puzzle_readiness, daily_puzzle_authoring, daily_puzzles cascade");
});

afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  await pool.end();
  try {
    await admin.query(`drop database if exists "${databaseName}"`);
  } finally {
    await admin.end();
  }
});

async function legacyReservation(puzzleDate: string, source: BlueprintRecipeSource) {
  const { rows: [job] } = await pool.query(`
    insert into daily_puzzle_authoring (puzzle_date, recipe_source, menu_name, menu_name_en, openai_model, generation_model,
      generation_seed, generation_output, deadline_at)
    values ($1, $2, $4, $5, 'legacy-openai', 'legacy-model', 1, $3, now() + interval '1 hour') returning *
  `, [puzzleDate, source, LEGACY_DAILY_IMAGE_OUTPUT, source.menuName, source.menuNameEn]);
  return job;
}

function proposal(request: LlmMenuRequest) {
  return {
    date: request.date,
    menu: {
      menuName: "menuName" in request ? request.menuName : `테스트 요리 ${request.date}`,
      category: "category" in request ? request.category : "western",
      menuNameEn: `Fixture dish ${request.date}`,
    },
  };
}

function fakeProvider(reply: (requests: LlmMenuRequest[]) => Response | Promise<Response> =
  (requests) => Response.json(completedRecipe({ entries: requests.map(proposal) }))) {
  const request = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(init?.body));
    expect(body.text.format).toMatchObject({ name: "daily_food_menu_proposals", strict: true });
    const input = JSON.parse(body.input);
    expect(input).not.toHaveProperty("candidates");
    expect(input.ingredientCatalog).toHaveLength(120);
    return reply(input.requests);
  });
  return { request, openai: new OpenAIRecipeClient(request) };
}

it("fills only tomorrow through day 30 across KST midnight and preserves an older reservation and direct selection", async () => {
  const beforeMidnight = new Date("2032-02-28T14:59:59Z");
  const clock = () => beforeMidnight;
  const legacy = await legacyReservation("2032-03-05", catalogMenu("BLT 피자")!);
  await commitMenuSelection(db, date, 0, selected, "direct", clock);

  const { openai, request } = fakeProvider();
  expect(await fillMenuPlanningHorizon(db, beforeMidnight, { openai })).toBe(28);
  expect(request).toHaveBeenCalledTimes(4);
  const { rows: covered } = await pool.query(`
    select puzzle_date::text as date from daily_menu_plans
    union select puzzle_date::text from daily_puzzle_authoring order by date
  `);
  expect(covered.map(({ date }) => date)).toEqual(
    Array.from({ length: 30 }, (_, index) => addCalendarDays("2032-02-29", index)),
  );
  expect(await fillMenuPlanningHorizon(db, new Date("2032-02-28T15:00:00Z"), { openai })).toBe(1);
  expect((await getMenuCalendar(db, "2032-03", "2032-02-29")).find((day) => day.date === date))
    .toMatchObject({ revision: 1, menuName: "양저우 볶음밥" });
  expect((await getMenuCalendar(db, "2032-02", "2032-02-29")).find((day) => day.date === "2032-02-29"))
    .toMatchObject({ revision: 1 });
  expect((await pool.query("select * from daily_puzzle_authoring")).rows).toEqual([legacy]);
  expect((await pool.query("select 1 from daily_puzzle_combination_images")).rowCount).toBe(0);
});

it("fills an empty horizon in bounded cuisine batches with 3 or 4 dates each and no authoring", async () => {
  vi.stubEnv("FOODLE_ACTIVE_INGREDIENT_CATALOG_VERSION", STATIC_INGREDIENT_CATALOG_V2_VERSION);
  const { openai, request } = fakeProvider();
  expect(await fillMenuPlanningHorizon(db, preparation, { openai })).toBe(30);
  const { rows } = await pool.query(`
    select source->>'category' as category, count(*)::int as count,
      bool_and(source->>'policy' = 'llm-menu-v1' and not (source ? 'sourceUrl')) as llm
    from daily_menu_plan_revisions group by category order by category
  `);
  expect(rows.map(({ category }) => category)).toEqual([
    "chinese", "dessert", "japanese", "korean", "mexican", "other", "vietnamese", "western",
  ]);
  expect(rows.map(({ count }) => count).sort()).toEqual([3, 3, 4, 4, 4, 4, 4, 4]);
  expect(rows.every(({ llm }) => llm)).toBe(true);
  expect(await fillMenuPlanningHorizon(db, preparation, { openai })).toBe(0);
  expect(request).toHaveBeenCalledTimes(4);
  for (const [, init] of request.mock.calls) {
    const body = JSON.parse(String(init?.body));
    const { ingredientCatalog } = JSON.parse(body.input);
    expect(body.store).toBe(false);
    expect(ingredientCatalog).toContainEqual({ key: "flat_rice_noodles", nameEn: "flat rice noodles" });
    expect(ingredientCatalog).toContainEqual({ key: "pork", nameEn: "pork" });
    expect(ingredientCatalog).toContainEqual({ key: "cilantro", nameEn: "cilantro" });
    expect(ingredientCatalog).not.toContainEqual({ key: "pork_belly", nameEn: "pork belly" });
    expect(ingredientCatalog).not.toContainEqual({ key: "beef_steak", nameEn: "beef steak" });
  }
  expect((await pool.query("select 1 from daily_puzzle_authoring")).rowCount).toBe(0);
  expect((await pool.query("select 1 from daily_puzzle_combination_images")).rowCount).toBe(0);
});

it("uses sparse future counts and breaks ties by recent published cuisine while retaining partial results", async () => {
  const previousTitle = "양저우 볶음밥";
  await pool.query(`
    insert into daily_puzzles (puzzle_date, status, target_image_url, public_data,
      answer_recipe, internal_menu_name, generation_prompt, generation_seed, menu_name, menu_name_en)
    values ('2032-02-01', 'published', 'fixture', '{}', jsonb_build_object('title', $1::text), $1, 'fixture', 0, $1, $2)
  `, [previousTitle, selected.menuNameEn]);
  const clock = () => preparation;
  for (const [index, name] of ["기존 한식 1", "기존 한식 2"].entries()) {
    await commitMenuSelection(db, addCalendarDays(date, index + 1), 0,
      createLlmMenuSource({ menuName: name, category: "korean", menuNameEn: `Existing Korean dish ${index}` })!, "direct", clock);
  }

  const missing = addCalendarDays(date, 4);
  const duplicate = addCalendarDays(date, 5);
  const { openai } = fakeProvider((requests) => {
    if (requests.some(({ date }) => date === missing)) return new Response(null, { status: 503 });
    return Response.json(completedRecipe({ entries: requests.map((request) => {
      if (request.date === date) {
        expect(request).toMatchObject({ category: "western", excludedNames: expect.arrayContaining(["Young Chow Fried Rice"]) });
      }
      if (request.date === duplicate) return {
        ...proposal(request), menu: { ...proposal(request).menu, menuNameEn: "Young-Chow Fried Rice" },
      };
      return proposal(request);
    }) }));
  });
  const filled = await fillMenuPlanningHorizon(db, preparation, { openai });
  expect(filled).toBeGreaterThan(0);
  expect(filled).toBeLessThan(28);
  expect((await getDateMenuPlanning(db, date)).history[0].source).toMatchObject({ category: "western" });
  expect((await getDateMenuPlanning(db, missing)).summary.failure).toBe("menu_unavailable");
  expect((await getDateMenuPlanning(db, duplicate)).summary.failure).toBe("menu_unavailable");
  expect((await getDateMenuPlanning(db, addCalendarDays(date, 1))).history[0].menuName).toBe("기존 한식 1");
  expect((await pool.query("select answer_recipe->>'title' as title from daily_puzzles")).rows)
    .toEqual([{ title: previousTitle }]);
});

it("previews a new dish and checks current menu, neighbor names, and stale revisions", async () => {
  const clock = () => preparation;
  const neighbor = addCalendarDays(date, 30);
  const occupiedSource = catalogMenu("키츠네 우동")!;
  await commitMenuSelection(db, date, 0, selected, "direct", clock);
  await commitMenuSelection(db, neighbor, 0, occupiedSource, "direct", clock);
  const result = (name: string, nameEn: string) => fakeProvider(([request]) => {
    expect(request.excludedNames).toEqual(expect.arrayContaining(["Young Chow Fried Rice", "Kitsune Udon"]));
    return Response.json(completedRecipe({ entries: [{
      ...proposal(request), menu: { ...proposal(request).menu, menuName: name, menuNameEn: nameEn },
    }] }));
  });
  const scope = { date, revision: 1 };
  const { openai, request } = result("물곰탕", "Snailfish Soup");
  const source = await proposeMenuEdit(db, scope, preparation, openai);
  expect(source).toMatchObject({ menuName: "물곰탕", policy: "llm-menu-v1" });
  expect(catalogMenu(source.menuName)).toBeUndefined();
  await expect(proposeMenuEdit(db, { ...scope, revision: 0 }, preparation, openai)).rejects.toThrow("revision_conflict");
  expect(request).toHaveBeenCalledTimes(1);
  for (const [menuName, menuNameEn] of [["양저우-볶음밥", "Rice Dish"], ["다른 테스트 요리", "Kitsune Udon"]]) {
    await expect(proposeMenuEdit(db, scope, preparation, result(menuName, menuNameEn).openai))
      .rejects.toThrow("duplicate_menu");
  }
  await expect(commitMenuSelection(db, date, 1, occupiedSource, "recommended", clock)).rejects.toThrow("duplicate_menu");
  await commitMenuSelection(db, date, 1, source, "recommended", clock);
  expect((await getDateMenuPlanning(db, date)).history.map(({ menuId, selectedBy }) => [menuId, selectedBy]))
    .toEqual([[source.id, "recommended"], [selected.id, "direct"]]);
  expect((await pool.query("select 1 from daily_puzzle_authoring")).rowCount).toBe(0);
});

it("keeps valid sibling proposals and rejects bad classification and English names across the same batch", async () => {
  const duplicate = "Common Dish";
  let mixedDates: string[] = [];
  const { openai } = fakeProvider((requests) => {
    if (!requests.some((entry) => "category" in entry && entry.category === "korean")) {
      return Response.json(completedRecipe({ entries: requests.map(proposal) }));
    }
    const [first, next, invalid, generic, ...others] = requests.map(proposal);
    const invalidEnglish = others.find(({ menu }) => menu.category === "chinese")!;
    mixedDates = [first.date, next.date, invalid.date, generic.date, invalidEnglish.date];
    return Response.json(completedRecipe({ entries: [
      { ...first, menu: { ...first.menu, menuNameEn: duplicate } },
      { ...next, menu: { ...next.menu, menuNameEn: "ＣＯＭＭＯＮ－ＤＩＳＨ" } },
      { ...invalid, menu: { ...invalid.menu, category: "fabricated" } },
      { ...generic, menu: { ...generic.menu, menuName: "시식" } },
      ...others.map((entry) => entry === invalidEnglish ? { ...entry, menu: { ...entry.menu, menuNameEn: "영문명 누락" } } : entry),
    ] }));
  });
  expect(await fillMenuPlanningHorizon(db, preparation, { openai })).toBe(26);
  expect((await getDateMenuPlanning(db, mixedDates[0])).history).toHaveLength(1);
  for (const rejected of mixedDates.slice(1)) {
    expect((await getDateMenuPlanning(db, rejected)).summary.failure).toBe("menu_unavailable");
  }
});

it("leaves locks free during proposal and preserves the date and English-name winners committed while waiting", async () => {
  const clock = () => preparation;
  const duplicateDate = addCalendarDays(date, 1);
  const neighbor = addCalendarDays(date, 30);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const { openai, request } = fakeProvider(async (requests) => {
    await wait;
    return Response.json(completedRecipe({ entries: requests.map(proposal) }));
  });
  const fill = fillMenuPlanningHorizon(db, preparation, { openai });
  const writer = createDatabase(databaseUrl.toString(), { statement_timeout: 2_000 });
  try {
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(4));
    await commitMenuSelection(writer.db, date, 0, selected, "direct", clock);
    const duplicateWinner = createLlmMenuSource({
      menuName: "영문명 충돌 대조군", category: "other", menuNameEn: `Fixture dish ${duplicateDate}`,
    })!;
    await commitMenuSelection(writer.db, neighbor, 0, duplicateWinner, "direct", clock);
  } finally {
    release();
    await writer.pool.end();
  }
  expect(await fill).toBe(28);
  expect((await getDateMenuPlanning(db, date)).history).toMatchObject([{ source: selected, selectedBy: "direct" }]);
  expect((await getDateMenuPlanning(db, duplicateDate)).summary.failure).toBe("menu_unavailable");
  expect((await getDateMenuPlanning(db, neighbor)).history).toHaveLength(1);
});

it("keeps a stored URL-based direct selection and independent recipe evidence intact", async () => {
  const source: BlueprintRecipeSource = {
    id: "legacy-harvest-rice", menuName: "가을 수확 라이스", menuNameEn: "Harvest Rice", category: "western",
    sourceUrl: directUrl, slots: [], baseDetailsEn: ["rice"],
    recipeEvidence: { title: "Harvest rice", base: "1 cup white rice", ingredients: [
      "1 cup white rice", "1 carrot", "1 cup broccoli", "1 chicken breast",
    ] },
    ingredientEvidence: ["broccoli", "carrot", "chicken_breast"]
      .map((canonicalKey) => ({ canonicalKey, dishDetailEn: canonicalKey.replaceAll("_", " ") })),
  };
  await commitMenuSelection(db, date, 0, source, "direct", () => preparation);
  const { openai } = fakeProvider();
  await fillMenuPlanningHorizon(db, preparation, { openai });
  expect((await getDateMenuPlanning(db, date)).history).toMatchObject([{ source, revision: 1, selectedBy: "direct" }]);
});

it("serializes conflicting selections and rejects edits on the selected KST date", async () => {
  const clock = () => preparation;
  const attempts = await Promise.allSettled([
    commitMenuSelection(db, date, 0, selected, "direct", clock),
    commitMenuSelection(db, addCalendarDays(date, 1), 0, createLlmMenuSource({ menuName: "양주 볶음밥", menuNameEn: "Young-Chow Fried Rice", category: "chinese" })!, "direct", clock),
  ]);
  expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  expect(attempts.find(({ status }) => status === "rejected")).toMatchObject({ reason: { code: "duplicate_menu" } });
  await expect(commitMenuSelection(db, date, 0, selected, "direct", () => new Date("2032-02-29T15:00:00Z")))
    .rejects.toThrow("date_started");
});

it("includes the planning-only 30-day edge and excludes the following day", async () => {
  const clock = () => new Date("2031-01-01T00:00:00Z");
  const candidate = createLlmMenuSource({ menuName: "영문명 경계 요리", menuNameEn: "Young Chow-Fried Rice", category: "chinese" })!;
  await commitMenuSelection(db, "2031-01-30", 0, selected, "direct", clock);
  await expect(commitMenuSelection(db, "2031-03-01", 0, candidate, "direct", clock)).rejects.toThrow("duplicate_menu");
  await expect(commitMenuSelection(db, "2031-03-02", 0, candidate, "direct", clock)).resolves.toMatchObject({
    menuName: candidate.menuName, menuNameEn: candidate.menuNameEn,
  });
});

it("keeps committed reservations while ignoring a transient recovery menu during authoring", async () => {
  const neighbor = addCalendarDays(date, 1);
  await legacyReservation(neighbor, selected);
  const transient = catalogMenu("BLT 피자")!;
  await pool.query(`
    insert into daily_puzzle_authoring (puzzle_date, openai_model, generation_model, generation_seed,
      generation_output, deadline_at, blueprint_recovery, menu_name, menu_name_en)
    select $2, openai_model, generation_model, generation_seed, generation_output, deadline_at, $3, $4, $5
    from daily_puzzle_authoring where puzzle_date = $1
  `, [neighbor, addCalendarDays(date, 2), { current: { menuId: transient.id, phase: "initial" } },
    transient.menuName, transient.menuNameEn]);
  await pool.query(`
    update daily_puzzle_authoring set blueprint_recovery = $2 where puzzle_date = $1
  `, [neighbor, { current: { menuId: "uncommitted-recovery-id", phase: "correction" } }]);
  const request = { puzzleDate: date, rejectedDrafts: [] };
  const authoring = await readMenuReservations(db, request);
  const planning = await readMenuReservations(db, request, true);
  expect(authoring.isUsed({ ...selected, id: "other-id", menuName: "다른 볶음밥" })).toBe(true);
  expect(authoring.isUsed(transient)).toBe(false);
  expect(planning.isUsed(transient)).toBe(true);
});

it("rolls back the menu revision if an after-authoring switch fails in the same transaction", async () => {
  const clock = () => preparation;
  await commitMenuSelection(db, date, 0, selected, "direct", clock);
  const job = await legacyReservation(date, selected);
  const next = catalogMenu("BLT 피자")!;
  await expect(commitMenuSelection(db, date, 1, next, "direct", clock, async (tx, input) => {
    expect(input.job?.generationId).toBe(job.generation_id);
    expect(input.selection).toMatchObject({ revision: 2, menuId: next.id });
    expect((await getDateMenuPlanning(db, date)).history.map(({ menuId }) => menuId)).toEqual([selected.id]);
    expect((await tx.query.dailyMenuPlans.findFirst())?.revision).toBe(2);
    throw new Error("fixture replacement failed");
  })).rejects.toThrow("fixture replacement failed");
  expect((await getDateMenuPlanning(db, date)).history.map(({ menuId }) => menuId)).toEqual([selected.id]);
  expect((await pool.query("select * from daily_puzzle_authoring")).rows).toEqual([job]);
});

it("releases the scheduled fallback lock and honors a manual choice committed during its proposal", async () => {
  const clock = () => preparation;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const mock = fakeProvider(async (requests) => {
    await wait;
    return Response.json(completedRecipe({ entries: requests.map(proposal) }));
  });
  const request = vi.fn<typeof fetch>(async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.text.format.name === "daily_food_menu_proposals") return mock.request(url, init);
    expect(JSON.parse(body.input).menuCandidates).toMatchObject([{ sourceId: selected.id }]);
    return new Response(null, { status: 503 });
  });
  const openai = new OpenAIRecipeClient(request);
  const pending = advancePuzzleAuthoring(db, date, preparation, openai, true);
  const writer = createDatabase(databaseUrl.toString(), { statement_timeout: 2_000 });
  try {
    await vi.waitFor(() => expect(mock.request).toHaveBeenCalledTimes(1));
    await expect(advancePuzzleAuthoring(writer.db, date, preparation, openai, true))
      .resolves.toMatchObject({ status: "failed", reason: "menu_unavailable" });
    await commitMenuSelection(writer.db, date, 0, selected, "direct", clock);
  } finally {
    release();
    await writer.pool.end();
  }
  await expect(pending).resolves.toMatchObject({ status: "pending" });
  expect(mock.request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect((await getDateMenuPlanning(db, date)).history).toMatchObject([{ source: selected, selectedBy: "direct" }]);
  expect((await pool.query("select menu_plan_revision, recipe_source from daily_puzzle_authoring")).rows)
    .toEqual([{ menu_plan_revision: 1, recipe_source: null }]);
});

it("records one unsuccessful proposal and the first 22:00 readiness across a worker restart", async () => {
  const { request, openai } = fakeProvider(() => new Response(null, { status: 503 }));
  const runAt = async (now: Date) => {
    const stop = new AbortController();
    const log = vi.fn();
    await runDailyPuzzleWorker({
      now: () => now,
      inspect: (date) => inspectPuzzleAuthoringStatus(db, date),
      advance: (date, tick) => advancePuzzleAuthoring(db, date, tick, openai, true),
      publish: (date, tick) => autoPublishPuzzleAuthoring(db, date, tick),
      recordReadiness: (date, result, tick) => recordPuzzleReadiness(db, date, result, tick),
      log,
      nextBatchDelay: async () => {
        stop.abort();
        return 0;
      },
    }, stop.signal);
    return log;
  };
  const attempted = await runAt(preparation);
  expect(attempted).toHaveBeenCalledWith({ date, event: "authoring_failed", reason: "menu_unavailable" });
  const { rows: [plan] } = await pool.query(
    "select revision, worker_attempted_at, failure from daily_menu_plans where puzzle_date = $1", [date],
  );
  expect(plan).toEqual({ revision: 0, worker_attempted_at: preparation, failure: "menu_unavailable" });
  expect((await pool.query("select 1 from daily_puzzle_authoring where puzzle_date = $1", [date])).rowCount).toBe(0);

  const checkAt = new Date("2032-02-29T13:00:00Z");
  const readiness = await runAt(checkAt);
  expect(readiness).toHaveBeenCalledWith({
    date, event: "authoring_readiness", status: "failed", ready: false, reason: "menu_unavailable",
  });
  const afterRestart = await runAt(new Date("2032-02-29T14:59:59Z"));
  expect(afterRestart.mock.calls.flat().map(({ event }) => event)).not.toContain("authoring_readiness");
  expect((await getDateMenuPlanning(db, date)).summary.readiness)
    .toEqual({ puzzleDate: date, checkedAt: checkAt, status: "failed", reason: "menu_unavailable" });
  expect((await pool.query("select worker_attempted_at from daily_menu_plans where puzzle_date = $1", [date])).rows)
    .toEqual([{ worker_attempted_at: preparation }]);
  expect(request).toHaveBeenCalledTimes(1);
  expect((await pool.query("select 1 from daily_puzzle_combination_images")).rowCount).toBe(0);
});
