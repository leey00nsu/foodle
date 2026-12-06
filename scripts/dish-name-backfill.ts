import type { Client } from "pg";
import { z } from "zod";

import type { DishNames } from "@/entities/puzzle/model/menu-calendar";
import { blueprintRecipeSources, type DailyBlueprintSource } from "@/server/authoring/blueprint-recipe-sources";
import { validateDailyPuzzleBlueprint, validateSavedDailyPuzzleBlueprint } from "@/server/authoring/daily-puzzle-blueprint";
import { isEnglishMenuName, isKoreanMenuName, normalizedMenuName } from "@/server/authoring/recipe-source-names";
import { groundedRecipeSources } from "@/server/authoring/recipe-sources";
import { staticRecipeSources } from "@/server/authoring/static-recipe-sources";

const reviewReason = z.string().trim().min(1);
export const dishNameReviewSchema = z.strictObject({
  names: z.record(z.string(), z.strictObject({
    menuName: z.string().min(1).refine(isKoreanMenuName).optional(),
    menuNameEn: z.string().trim().min(1).refine(isEnglishMenuName),
    reason: reviewReason,
  })).default({}),
  collisions: z.record(z.string(), reviewReason).default({}),
});

type DishNameReview = z.infer<typeof dishNameReviewSchema>;
type ExistingNames = { menuName?: string | null; menuNameEn?: string | null };
type OldSource = ExistingNames & { id?: string; aliases?: unknown };
type OldRecipe = { answerRecipe?: { title?: string } };
type OldBlueprint = { sourceId?: string; dishNameKo?: string };
type OldPuzzle = ExistingNames & {
  id: string; puzzleDate: string; internalMenuName: string; title?: string;
  answerRecipe?: { title?: string }; blueprint?: OldBlueprint | null;
};
type RejectedDraft = ExistingNames & {
  puzzleId: string; recipeSource?: OldSource | null; recipe?: OldRecipe; blueprint?: OldBlueprint;
};
type OldJob = ExistingNames & {
  puzzleDate: string; puzzleId: string | null; status: string; menuPlanRevision: number | null;
  recipeSource?: OldSource | null; recipe?: OldRecipe | null; blueprint?: OldBlueprint | null;
  blueprintRecovery?: { current?: { menuId: string } | null } | null; rejectedDrafts: RejectedDraft[];
};
type OldRevision = ExistingNames & {
  puzzleDate: string; revision: number; menuId: string | null; source: OldSource | null; selectedBy: string;
};

type Target =
  | { table: "puzzle"; id: string; source?: never }
  | { table: "revision"; date: string; revision: number; source?: true }
  | { table: "job" | "backup"; date: string; path: string[]; source?: true };

type Occurrence = {
  location: string;
  target: Target;
  date: string;
  id?: string;
  stored: ExistingNames;
  korean?: string | null;
  aliases?: unknown;
  storedSeal?: { blueprint: OldBlueprint; authoredTitle: string; source: DailyBlueprintSource };
};

type Change = { entry: Occurrence; names: DishNames };
type Issue = { code: string; location: string };
const catalog = [
  ...groundedRecipeSources, ...staticRecipeSources, ...blueprintRecipeSources,
  { id: "fixture-beef-bibimbap", menuName: "소고기 비빔밥", menuNameEn: "Beef Bibimbap" },
];

function distinct(values: Iterable<string>) {
  return [...new Set(values)].sort();
}

function knownNames(entry: Occurrence) {
  const key = normalizedMenuName(entry.korean ?? "");
  return catalog.filter(({ id, menuName }) => normalizedMenuName(menuName) === key ||
    (id === entry.id && (!key || (!isKoreanMenuName(entry.korean ?? "") && key === normalizedMenuName(id)))));
}

function locationOf(target: Target) {
  switch (target.table) {
    case "puzzle": return `puzzle/${target.id}`;
    case "revision": return `revision/${target.date}/${target.revision}${target.source ? "/source" : ""}`;
    default: return [target.table, target.date, ...target.path].join("/");
  }
}

async function readOccurrences(client: Client) {
  const { rows: puzzles } = await client.query<OldPuzzle>(`
    select id, puzzle_date::text as "puzzleDate", internal_menu_name as "internalMenuName",
      answer_recipe->>'title' as title, blueprint,
      to_jsonb(p)->>'menu_name' as "menuName", to_jsonb(p)->>'menu_name_en' as "menuNameEn"
    from daily_puzzles p order by puzzle_date
  `);
  const { rows: jobs } = await client.query<OldJob>(`
    select puzzle_date::text as "puzzleDate", puzzle_id as "puzzleId", status, menu_plan_revision as "menuPlanRevision",
      recipe_source as "recipeSource", recipe, blueprint, blueprint_recovery as "blueprintRecovery",
      rejected_drafts as "rejectedDrafts",
      to_jsonb(j)->>'menu_name' as "menuName", to_jsonb(j)->>'menu_name_en' as "menuNameEn"
    from daily_puzzle_authoring j order by puzzle_date
  `);
  const { rows: revisions } = await client.query<OldRevision>(`
    select puzzle_date::text as "puzzleDate", revision, menu_id as "menuId", menu_name as "menuName",
      to_jsonb(r)->>'menu_name_en' as "menuNameEn", source, selected_by as "selectedBy"
    from daily_menu_plan_revisions r order by puzzle_date, revision
  `);
  const { rows: plans } = await client.query<{ date: string; revision: number }>(
    "select puzzle_date::text as date, revision from daily_menu_plans where revision > 0 order by puzzle_date",
  );
  const { rows: backups } = await client.query<{ date: string; job: OldJob; puzzle: OldPuzzle }>(`
    select puzzle_date::text as date, backup->'job' as job, backup->'puzzle' as puzzle
    from daily_puzzle_reviews where backup is not null order by puzzle_date
  `);
  const entries: Occurrence[] = [];
  const issues: Issue[] = [];
  const revisionByKey = new Map(revisions.map((r) => [`${r.puzzleDate}/${r.revision}`, r]));
  const puzzleById = new Map(puzzles.map((puzzle) => [puzzle.id, puzzle]));
  const jobByDate = new Map(jobs.map((job) => [job.puzzleDate, job]));
  const puzzleByDate = new Map(puzzles.map((puzzle) => [puzzle.puzzleDate, puzzle]));

  function add(
    target: Target, date: string, stored: ExistingNames, korean?: string | null, id?: string, aliases?: unknown,
    storedSeal?: Occurrence["storedSeal"],
  ) {
    const location = locationOf(target);
    const name = stored.menuName ?? korean;
    if (name != null && typeof name !== "string") issues.push({ code: "invalid_stored_korean", location });
    entries.push({ target, location, date, id, stored, korean: typeof name === "string" ? name : undefined, aliases, storedSeal });
  }

  function addSource(
    target: Target, date: string, source: OldSource, korean?: string | null,
    activeJob?: Pick<OldJob, "blueprint" | "recipe">,
  ) {
    if (!source.id || typeof source.id !== "string") {
      issues.push({ code: "invalid_source_id", location: locationOf(target) });
    }
    const authoredTitle = activeJob?.recipe?.answerRecipe?.title;
    const storedSeal = activeJob?.blueprint && typeof authoredTitle === "string"
      ? { blueprint: activeJob.blueprint, authoredTitle, source: source as DailyBlueprintSource }
      : undefined;
    add(target, date, source, korean, source.id, source.aliases, storedSeal);
  }

  function addPuzzle(target: Target, puzzle: OldPuzzle, job?: OldJob) {
    const source = job?.recipeSource;
    add(target, puzzle.puzzleDate, puzzle, puzzle.title ?? puzzle.answerRecipe?.title ?? puzzle.blueprint?.dishNameKo,
      source?.id ?? puzzle.blueprint?.sourceId ?? puzzle.internalMenuName, source?.aliases);
  }

  function addJob(job: OldJob, puzzle?: OldPuzzle, backup = false) {
    const date = job.puzzleDate;
    const target = (path: string[], source?: true): Target =>
      ({ table: backup ? "backup" : "job", date, path: [...(backup ? ["job"] : []), ...path], source });
    const root = target([]);
    const source = job.recipeSource;
    const planned = job.menuPlanRevision === null ? undefined : revisionByKey.get(`${date}/${job.menuPlanRevision}`);
    if (job.menuPlanRevision !== null && !planned) {
      issues.push({ code: "missing_job_revision", location: locationOf(root) });
    }
    const id = source?.id ?? job.blueprint?.sourceId ?? job.blueprintRecovery?.current?.menuId ??
      planned?.menuId ?? puzzle?.blueprint?.sourceId ?? puzzle?.internalMenuName;
    const title = job.blueprint?.dishNameKo ?? job.recipe?.answerRecipe?.title ?? puzzle?.title ?? puzzle?.answerRecipe?.title;
    if (source || job.recipe || job.blueprint || job.blueprintRecovery?.current || job.menuName != null ||
        job.menuNameEn != null || (puzzle && job.status !== "occupied")) {
      add(root, date, job, source?.menuName ?? title ?? planned?.menuName, id, source?.aliases);
    }
    if (source) addSource(target(["recipeSource"], true), date, source, title, job);
    if (!Array.isArray(job.rejectedDrafts)) {
      issues.push({ code: "invalid_rejected_history", location: locationOf(root) });
      return;
    }
    job.rejectedDrafts.forEach((draft, index) => {
      const rejectedSource = draft.recipeSource;
      const title = draft.recipe?.answerRecipe?.title ?? draft.blueprint?.dishNameKo;
      const path = ["rejectedDrafts", String(index)];
      add(target(path), date, draft, rejectedSource?.menuName ?? title,
        rejectedSource?.id ?? draft.blueprint?.sourceId, rejectedSource?.aliases);
      if (rejectedSource) addSource(target([...path, "recipeSource"], true), date, rejectedSource, title);
    });
  }

  for (const puzzle of puzzles) {
    const job = jobByDate.get(puzzle.puzzleDate);
    addPuzzle({ table: "puzzle", id: puzzle.id }, puzzle, job?.puzzleId === puzzle.id ? job : undefined);
  }
  for (const revision of revisions) {
    const { puzzleDate: date, revision: number, source } = revision;
    const target = { table: "revision", date, revision: number } as const;
    const puzzle = puzzleByDate.get(date);
    const job = jobByDate.get(date);
    const historicalSource = revision.selectedBy === "existing" && job?.puzzleId === puzzle?.id
      ? job?.recipeSource : undefined;
    add(target, date, revision, source?.menuName, source?.id ?? historicalSource?.id ?? revision.menuId ?? undefined,
      source?.aliases);
    if (source) addSource({ ...target, source: true }, date, source, revision.menuName);
  }
  for (const { date, revision } of plans) {
    if (!revisionByKey.has(`${date}/${revision}`)) {
      issues.push({ code: "missing_current_revision", location: `revision/${date}/${revision}` });
    }
  }
  for (const job of jobs) addJob(job, job.puzzleId ? puzzleById.get(job.puzzleId) : undefined);
  for (const { date, puzzle, job } of backups) {
    if (!puzzle || !job || puzzle.puzzleDate !== date || job.puzzleDate !== date || job.puzzleId !== puzzle.id) {
      issues.push({ code: "invalid_backup_reference", location: `backup/${date}` });
      continue;
    }
    addPuzzle({ table: "backup", date, path: ["puzzle"] }, puzzle, job);
    addJob(job, puzzle, true);
  }
  return { entries, issues };
}

function groupBy<T>(rows: T[], keyFor: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyFor(row);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}

export async function planDishNameBackfill(client: Client, review: DishNameReview) {
  const { entries, issues } = await readOccurrences(client);
  const decisions = entries.map((entry) => {
    const operator = Object.hasOwn(review.names, entry.location) ? review.names[entry.location] : undefined;
    const candidates = knownNames(entry);
    const existingKorean = typeof entry.korean === "string" && isKoreanMenuName(entry.korean) ? entry.korean : undefined;
    if (existingKorean && operator?.menuName && operator.menuName !== existingKorean) {
      issues.push({ code: "korean_name_change", location: entry.location });
    }
    const catalogKorean = distinct(candidates.map(({ menuName }) => menuName));
    const menuName = existingKorean ?? operator?.menuName ?? (catalogKorean.length === 1 ? catalogKorean[0] : undefined);
    const storedEnglish = entry.stored.menuNameEn;
    if (storedEnglish != null && (typeof storedEnglish !== "string" || !isEnglishMenuName(storedEnglish))) {
      issues.push({ code: "invalid_stored_english", location: entry.location });
    }
    if (storedEnglish && operator && operator.menuNameEn !== storedEnglish) {
      issues.push({ code: "english_name_change", location: entry.location });
    }
    const trusted = distinct(candidates.filter((candidate) => candidate.menuName === menuName ||
      normalizedMenuName(candidate.menuName) === normalizedMenuName(menuName ?? ""))
      .map(({ menuNameEn }) => menuNameEn));
    const aliases = Array.isArray(entry.aliases)
      ? distinct(entry.aliases.filter((alias): alias is string => typeof alias === "string" && isEnglishMenuName(alias))) : [];
    return { entry, menuName, trusted, aliases, confirmed: storedEnglish ?? operator?.menuNameEn, reason: operator?.reason };
  });

  const resolved: Change[] = [];
  const rows = [...groupBy(decisions, ({ entry, menuName }) =>
    entry.id && menuName ? JSON.stringify([entry.id, normalizedMenuName(menuName)]) : entry.location,
  ).values()].flatMap((group) => {
    const confirmed = distinct(group.flatMap(({ confirmed }) => confirmed ? [confirmed] : []));
    const trusted = distinct(group.flatMap((decision) => decision.trusted));
    const candidates = distinct(group.flatMap((decision) => decision.aliases));
    const english = confirmed.length ? confirmed : trusted;
    return group.map(({ entry, menuName, reason }) => {
      const menuNameEn = english.length === 1 ? english[0] : undefined;
      if (!menuName) issues.push({ code: "missing_korean", location: entry.location });
      if (!menuNameEn) issues.push({
        code: english.length > 1 ? "conflicting_english" : candidates.length > 1 ? "ambiguous_english" : "unreviewed_english",
        location: entry.location,
      });
      if (menuName && menuNameEn) {
        const names = { menuName, menuNameEn };
        const seal = entry.storedSeal;
        if (seal && seal.source.menuName !== menuName && (
          !validateDailyPuzzleBlueprint(seal.blueprint, entry.date, [seal.source]) ||
          !validateSavedDailyPuzzleBlueprint(seal.blueprint, entry.date, { ...seal.source, ...names }, seal.authoredTitle)
        )) {
          issues.push({ code: "invalid_authored_seal", location: entry.location });
        }
        resolved.push({ entry, names });
      }
      return { location: entry.location, date: entry.date, id: entry.id, menuName, menuNameEn, candidates, trusted, confirmed, reason };
    });
  });
  const locations = new Set(entries.map(({ location }) => location));
  for (const location of Object.keys(review.names)) {
    if (!locations.has(location)) issues.push({ code: "unknown_review_location", location });
  }

  const collisions = (["menuName", "menuNameEn"] as const).flatMap((field) =>
    [...groupBy(resolved, ({ names }) => normalizedMenuName(names[field]))].flatMap(([name, matches]) => {
      const other = field === "menuName" ? "menuNameEn" : "menuName";
      if (new Set(matches.map(({ names }) => normalizedMenuName(names[other]))).size < 2) return [];
      const key = `${field}:${name}`;
      const reason = Object.hasOwn(review.collisions, key) ? review.collisions[key] : undefined;
      if (!reason) issues.push({ code: "unreviewed_collision", location: key });
      return [{ key, locations: matches.map(({ entry }) => entry.location).sort(), reason }];
    }),
  );
  const collisionKeys = new Set(collisions.map(({ key }) => key));
  for (const key of Object.keys(review.collisions)) {
    if (!collisionKeys.has(key)) issues.push({ code: "unknown_collision_review", location: key });
  }
  const changes = resolved.filter(({ entry, names }) => entry.stored.menuName !== names.menuName ||
    entry.stored.menuNameEn !== names.menuNameEn || (entry.target.source && Object.hasOwn(entry.stored, "aliases")));
  return { changes, report: { ready: issues.length === 0, changes: changes.length, rows, issues, collisions } };
}

export async function applyDishNameChanges(client: Client, changes: Change[]) {
  if (!changes.length) return;
  const { rows: [trigger] } = await client.query<{ tgenabled: string }>(`
    select tgenabled from pg_trigger where tgrelid = 'daily_puzzle_authoring'::regclass
      and tgname = 'daily_puzzle_authoring_updated_at'
  `);
  const touchesJobs = changes.some(({ entry }) => entry.target.table === "job");
  if (touchesJobs && !trigger) throw new Error("DISH_NAMES_AUTHORING_TRIGGER_MISSING");
  const preserveJobTimestamp = touchesJobs && ["O", "A"].includes(trigger.tgenabled);
  if (preserveJobTimestamp) {
    await client.query("alter table daily_puzzle_authoring disable trigger daily_puzzle_authoring_updated_at");
  }
  for (const { entry: { target }, names } of changes) {
    switch (target.table) {
      case "puzzle":
        await client.query("update daily_puzzles set menu_name = $2, menu_name_en = $3 where id = $1",
          [target.id, names.menuName, names.menuNameEn]);
        break;
      case "revision":
        if (target.source) {
          await client.query(`
            update daily_menu_plan_revisions set source = (source - 'aliases') || $3::jsonb
            where puzzle_date = $1 and revision = $2
          `, [target.date, target.revision, names]);
        } else {
          await client.query(`
            update daily_menu_plan_revisions set menu_name = $3, menu_name_en = $4
            where puzzle_date = $1 and revision = $2
          `, [target.date, target.revision, names.menuName, names.menuNameEn]);
        }
        break;
      case "job":
        if (!target.path.length) {
          await client.query("update daily_puzzle_authoring set menu_name = $2, menu_name_en = $3 where puzzle_date = $1",
            [target.date, names.menuName, names.menuNameEn]);
        } else if (target.path[0] === "recipeSource") {
          await client.query(`
            update daily_puzzle_authoring set recipe_source = (recipe_source - 'aliases') || $2::jsonb where puzzle_date = $1
          `, [target.date, names]);
        } else {
          await patchDishNames(client, "daily_puzzle_authoring", "rejected_drafts", target.date, target.path.slice(1), names, target.source);
        }
        break;
      case "backup":
        await patchDishNames(client, "daily_puzzle_reviews", "backup", target.date, target.path, names, target.source);
        break;
    }
  }
  if (preserveJobTimestamp) {
    const setting = trigger.tgenabled === "A" ? "always " : "";
    await client.query(`alter table daily_puzzle_authoring enable ${setting}trigger daily_puzzle_authoring_updated_at`);
  }
}

async function patchDishNames(
  client: Client, table: "daily_puzzle_reviews" | "daily_puzzle_authoring",
  column: "backup" | "rejected_drafts", date: string, path: string[], names: DishNames, source?: true,
) {
  // PostgreSQL applies each patch at its exact path, without decoding or reserializing the payload.
  const previous = `${column} #> $2::text[]`;
  const value = source ? `(${previous}) - 'aliases'` : previous;
  const { rowCount } = await client.query(`
    update ${table} set ${column} = jsonb_set(${column}, $2::text[], (${value}) || $3::jsonb)
    where puzzle_date = $1 and jsonb_typeof(${previous}) = 'object'
  `, [date, path, names]);
  if (rowCount !== 1) throw new Error("DISH_NAMES_PATCH_TARGET_MISSING");
}
