import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { INGREDIENT_CANDIDATE_COUNT, MAX_ATTEMPTS, MAX_STARS } from "@/entities/puzzle/model/game-rules";
import {
  LEGACY_PIXEL_INGREDIENT_LABEL_MAX_LENGTH, LEGACY_PIXEL_INGREDIENT_PROMPT_MAX_LENGTH, type StaticIngredientCatalogVersion,
} from "@/entities/puzzle/model/ingredient-catalog";
import { LEADERBOARD_NICKNAME_LIMIT } from "@/entities/puzzle/model/leaderboard";
import type { AuthoringStatus, DishNames, PuzzleReadiness } from "@/entities/puzzle/model/menu-calendar";
import type { DailyPuzzleBlueprint } from "@/entities/puzzle/model/blueprint";
import type { PuzzleAssetCheck } from "@/entities/puzzle/model/puzzle-review";
import type {
  CookResult,
  CookSelection,
  PlayMode,
  PuzzlePublicData,
  RecipeAnswer,
} from "@/entities/puzzle/model/contracts";

import type { DailyImageOutput, ImageOutputProfile, OptionPrompts, PRECOMPUTED_IMAGE_MODE } from "@/server/generation/image-profile";
import type { COMBINATION_PROMPT_VERSION, CombinationPromptMap } from "@/server/generation/combination-prompts";
import type { AuthoredRecipe, ReviewEvidence } from "@/server/authoring/recipe-contract";
import type { DAILY_PUZZLE_BLUEPRINT_VERSION, DailyBlueprintDiagnostic } from "@/server/authoring/daily-puzzle-blueprint";
import type { LlmMenuSource } from "@/server/authoring/llm-menu-source";
import type { BlueprintRecipeSource } from "@/server/authoring/blueprint-recipe-sources";
import type { GroundedRecipeSource } from "@/server/authoring/recipe-sources";
import type { IconFailure, IngredientIconJob } from "@/server/authoring/ingredient-icon-jobs";
import type { VisualReviewState } from "@/server/authoring/visual-review-state";

const PUZZLE_STATUS_COLUMN_LENGTH = 20;
const SHA256_HEX_LENGTH = 64;

export const dailyPuzzles = pgTable(
  "daily_puzzles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    puzzleDate: date("puzzle_date", { mode: "string" }).notNull(),
    status: varchar("status", { length: PUZZLE_STATUS_COLUMN_LENGTH }).notNull().default("draft"),
    targetImageUrl: text("target_image_url").notNull(),
    publicData: jsonb("public_data").$type<PuzzlePublicData>().notNull(),
    answerRecipe: jsonb("answer_recipe").$type<RecipeAnswer>().notNull(),
    internalMenuName: text("internal_menu_name").notNull(),
    menuName: text("menu_name").notNull(),
    menuNameEn: text("menu_name_en").notNull(),
    generationPrompt: text("generation_prompt").notNull(),
    combinationPromptVersion: text("combination_prompt_version").$type<typeof COMBINATION_PROMPT_VERSION>(),
    combinationPrompts: jsonb("combination_prompts").$type<CombinationPromptMap>(),
    blueprintVersion: text("blueprint_version").$type<typeof DAILY_PUZZLE_BLUEPRINT_VERSION>(),
    blueprint: jsonb("blueprint").$type<DailyPuzzleBlueprint>(),
    ingredientCatalogVersion: text("ingredient_catalog_version").$type<StaticIngredientCatalogVersion>(),
    basePromptEn: text("base_prompt_en"),
    fixedFoodTagsEn: jsonb("fixed_food_tags_en").$type<readonly string[]>(),
    generationSeed: integer("generation_seed").notNull(),
    generationModel: text("generation_model"),
    generationModelId: text("generation_model_id"),
    imageMode: text("image_mode").$type<typeof PRECOMPUTED_IMAGE_MODE>(),
    generationOutput: jsonb("generation_output").$type<ImageOutputProfile | DailyImageOutput>(),
    optionPrompts: jsonb("option_prompts").$type<OptionPrompts>(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("daily_puzzles_date_unique").on(table.puzzleDate),
    check("daily_puzzles_status_check", sql`${table.status} in ('draft', 'published')`),
    check("daily_puzzles_menu_names_check", sql`${table.menuName} ~ '[^[:space:]]' and ${table.menuNameEn} ~ '[^[:space:]]'`),
  ],
);

export const gameSessions = pgTable(
  "game_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    puzzleId: uuid("puzzle_id")
      .notNull()
      .references(() => dailyPuzzles.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: SHA256_HEX_LENGTH }).notNull(),
    playMode: text("play_mode").$type<PlayMode>().notNull().default("daily"),
    attemptCount: integer("attempt_count").notNull().default(0),
    completed: boolean("completed").notNull().default(false),
    success: boolean("success").notNull().default(false),
    stars: integer("stars"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("game_sessions_puzzle_token_unique").on(
      table.puzzleId,
      table.tokenHash,
    ),
    index("game_sessions_token_idx").on(table.tokenHash),
    check("game_sessions_play_mode_check", sql`${table.playMode} in ('daily', 'archive')`),
    check(
      "game_sessions_attempt_count_check",
      sql`${table.attemptCount} between 0 and ${sql.raw(String(MAX_ATTEMPTS))}`,
    ),
    check(
      "game_sessions_stars_check",
      sql`${table.stars} is null or ${table.stars} between 0 and ${sql.raw(String(MAX_STARS))}`,
    ),
  ],
);

export const leaderboardEntries = pgTable(
  "leaderboard_entries",
  {
    sessionId: uuid("session_id").primaryKey()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    nickname: varchar("nickname", { length: LEADERBOARD_NICKNAME_LIMIT }).notNull(),
    registeredAt: timestamp("registered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("leaderboard_nickname_check", sql`char_length(${table.nickname}) between 1 and ${sql.raw(String(LEADERBOARD_NICKNAME_LIMIT))}`),
  ],
);

export const resultFeedback = pgTable(
  "result_feedback",
  {
    id: varchar("id", { length: SHA256_HEX_LENGTH }).primaryKey(),
    puzzleId: uuid("puzzle_id").notNull().references(() => dailyPuzzles.id),
    message: text("message").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("result_feedback_puzzle_idx").on(table.puzzleId),
    index("result_feedback_received_idx").on(table.receivedAt.desc().nullsFirst(), table.id.desc().nullsFirst()),
  ],
);

export const cookAttempts = pgTable(
  "cook_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    clientSubmissionId: uuid("client_submission_id").notNull(),
    attemptNumber: integer("attempt_number").notNull(),
    selections: jsonb("selections").$type<CookSelection[]>().notNull(),
    result: jsonb("result").$type<CookResult>().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true, mode: "date" }),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("cook_attempts_session_submission_unique").on(
      table.sessionId,
      table.clientSubmissionId,
    ),
    uniqueIndex("cook_attempts_session_number_unique").on(
      table.sessionId,
      table.attemptNumber,
    ),
    check(
      "cook_attempts_number_check",
      sql`${table.attemptNumber} between 1 and ${sql.raw(String(MAX_ATTEMPTS))}`,
    ),
  ],
);

export type DailyPuzzle = typeof dailyPuzzles.$inferSelect;
export type GameSession = typeof gameSessions.$inferSelect;

export const imageCache = pgTable(
  "image_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    puzzleId: uuid("puzzle_id")
      .notNull()
      .references(() => dailyPuzzles.id, { onDelete: "cascade" }),
    comboKey: varchar("combo_key", { length: SHA256_HEX_LENGTH }).notNull(),
    generationId: uuid("generation_id").notNull(),
    status: text("status").$type<"pending" | "ready" | "failed">().notNull(),
    imageUrl: text("image_url"),
    providerRequestId: text("provider_request_id"),
    useCount: integer("use_count").notNull().default(0),
    startBody: text("start_body"),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull(),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("image_cache_puzzle_combo_unique").on(table.puzzleId, table.comboKey),
    check("image_cache_status_check", sql`${table.status} in ('pending', 'ready', 'failed')`),
    check("image_cache_ready_check", sql`(${table.status} = 'ready') = (${table.imageUrl} is not null)
      and (${table.status} <> 'ready' or ${table.providerRequestId} is not null)`),
  ],
);

export const pendingCooks = pgTable(
  "pending_cooks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    clientSubmissionId: uuid("client_submission_id").notNull(),
    selections: jsonb("selections").$type<CookSelection[]>().notNull(),
    cacheId: uuid("cache_id")
      .notNull()
      .references(() => imageCache.id, { onDelete: "cascade" }),
    generationId: uuid("generation_id").notNull(),
    failed: boolean("failed").notNull().default(false),
    submittedAt: timestamp("submitted_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    uniqueIndex("pending_cooks_session_submission_unique").on(
      table.sessionId,
      table.clientSubmissionId,
    ),
    uniqueIndex("pending_cooks_session_active_unique").on(table.sessionId)
      .where(sql`not ${table.failed}`),
    index("pending_cooks_cache_generation_idx").on(table.cacheId, table.generationId),
  ],
);

export type ImageCache = typeof imageCache.$inferSelect;

export type AuthoringFailure =
  | "deadline"
  | "menu_unavailable"
  | "openai_invalid"
  | "openai_refused"
  | "openai_incomplete"
  | "openai_request"
  | "visual_quality_failed"
  | "combination_prompts_invalid"
  | "leesfield_project"
  | "leesfield_request"
  | "leesfield_status"
  | "leesfield_failed"
  | "leesfield_url"
  | "ingredient_icons_invalid";

type RejectedAuthoringDraft = DishNames & {
  puzzleId: string;
  targetImageUrl: string;
  providerRequestId: string;
  generationId?: string;
  startBody?: string;
  recipe: AuthoredRecipe;
  recipeSource?: GroundedRecipeSource | LlmMenuSource;
  blueprint?: DailyPuzzleBlueprint;
  blueprintVersion?: typeof DAILY_PUZZLE_BLUEPRINT_VERSION;
  ingredientCatalogVersion?: StaticIngredientCatalogVersion;
  reason: string;
  rejectedAt: string;
};

export type BlueprintRecoveryFailure = {
  menuId: string;
  attempt: number;
  diagnostic: DailyBlueprintDiagnostic;
};

export type BlueprintRecoveryState = {
  current: { menuId: string; phase: "initial" | "correction" } | null;
  attempt: number;
  excludedMenuIds: string[];
  lastFailure: BlueprintRecoveryFailure | null;
};

export type ImageBatchRetryItem = { comboKey: string; attempt: number };
export type ImageBatchRetry = { key: string; items: ImageBatchRetryItem[] };

export type MenuSelectionMethod = "automatic" | "recommended" | "direct" | "existing";

export const dailyMenuPlans = pgTable("daily_menu_plans", {
  puzzleDate: date("puzzle_date", { mode: "string" }).primaryKey(),
  revision: integer("revision").notNull().default(0),
  failure: text("failure").$type<"menu_unavailable">(),
  workerAttemptedAt: timestamp("worker_attempted_at", { withTimezone: true }),
}, (table) => [
  check("daily_menu_plans_revision_check", sql`${table.revision} >= 0`),
  check("daily_menu_plans_failure_check", sql`${table.failure} is null or
    (${table.revision} = 0 and ${table.failure} = 'menu_unavailable')`),
]);

export const dailyMenuPlanRevisions = pgTable("daily_menu_plan_revisions", {
  puzzleDate: date("puzzle_date", { mode: "string" }).notNull()
    .references(() => dailyMenuPlans.puzzleDate, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  menuId: text("menu_id"),
  menuName: text("menu_name").notNull(),
  menuNameEn: text("menu_name_en").notNull(),
  source: jsonb("source").$type<GroundedRecipeSource | BlueprintRecipeSource | LlmMenuSource>(),
  selectedBy: text("selected_by").$type<MenuSelectionMethod>().notNull(),
  selectedAt: timestamp("selected_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.puzzleDate, table.revision] }),
  check("daily_menu_plan_revisions_menu_names_check", sql`${table.menuName} ~ '[^[:space:]]' and ${table.menuNameEn} ~ '[^[:space:]]'`),
  check("daily_menu_plan_revisions_value_check", sql`${table.revision} > 0 and
    ${table.selectedBy} in ('automatic', 'recommended', 'direct', 'existing') and
    (${table.selectedBy} = 'existing' or (${table.source} is not null and ${table.menuId} is not null))`),
]);

export const dailyPuzzleReadiness = pgTable("daily_puzzle_readiness", {
  puzzleDate: date("puzzle_date", { mode: "string" }).primaryKey(),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  status: text("status").$type<PuzzleReadiness["status"]>().notNull(),
  reason: text("reason"),
}, (table) => [
  check("daily_puzzle_readiness_status_check", sql`${table.status} in
    ('pending', 'failed', 'draft', 'published', 'occupied', 'missing') and
    (${table.status} = 'published') = (${table.reason} is null)`),
]);

export const dailyPuzzleAuthoring = pgTable(
  "daily_puzzle_authoring",
  {
    puzzleDate: date("puzzle_date", { mode: "string" }).primaryKey(),
    status: text("status").$type<AuthoringStatus>()
      .notNull().default("pending"),
    puzzleId: uuid("puzzle_id").references(() => dailyPuzzles.id),
    openaiModel: text("openai_model").notNull(),
    menuPlanRevision: integer("menu_plan_revision"),
    menuName: text("menu_name"),
    menuNameEn: text("menu_name_en"),
    recipe: jsonb("recipe").$type<AuthoredRecipe>(),
    recipeSource: jsonb("recipe_source").$type<GroundedRecipeSource | BlueprintRecipeSource | LlmMenuSource>(),
    ingredientCatalogVersion: text("ingredient_catalog_version").$type<StaticIngredientCatalogVersion>(),
    combinationPromptVersion: text("combination_prompt_version").$type<typeof COMBINATION_PROMPT_VERSION>(),
    combinationPrompts: jsonb("combination_prompts").$type<CombinationPromptMap>(),
    blueprintVersion: text("blueprint_version").$type<typeof DAILY_PUZZLE_BLUEPRINT_VERSION>(),
    blueprint: jsonb("blueprint").$type<DailyPuzzleBlueprint>(),
    blueprintRecovery: jsonb("blueprint_recovery").$type<BlueprintRecoveryState>(),
    generationId: uuid("generation_id").notNull().defaultRandom(),
    generationModel: text("generation_model").notNull(),
    pixelModel: text("pixel_model"),
    imageProjectId: text("image_project_id"),
    imageBatchModelId: text("image_batch_model_id"),
    imageBatchSubmitBody: text("image_batch_submit_body"),
    imageBatchSubmitKey: text("image_batch_submit_key"),
    imageBatchProviderId: uuid("image_batch_provider_id"),
    imageBatchRetry: jsonb("image_batch_retry").$type<ImageBatchRetry>(),
    visualReview: jsonb("visual_review").$type<VisualReviewState>(),
    imageNextSubmitAt: timestamp("image_next_submit_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    blueprintSavedAt: timestamp("blueprint_saved_at", { withTimezone: true }),
    imageBatchReadyAt: timestamp("image_batch_ready_at", { withTimezone: true }),
    generationSeed: integer("generation_seed").notNull(),
    imageMode: text("image_mode").$type<typeof PRECOMPUTED_IMAGE_MODE>(),
    generationOutput: jsonb("generation_output").$type<ImageOutputProfile | DailyImageOutput>().notNull(),
    startBody: text("start_body"),
    providerRequestId: text("provider_request_id"),
    targetImageUrl: text("target_image_url"),
    ingredientIconJobs: jsonb("ingredient_icon_jobs").$type<IngredientIconJob[]>(),
    failure: text("failure").$type<AuthoringFailure>(),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull().defaultNow(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    reviewEvidence: jsonb("review_evidence").$type<ReviewEvidence>(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    adminPublishedAt: timestamp("admin_published_at", { withTimezone: true }),
    autoPublishedAt: timestamp("auto_published_at", { withTimezone: true }),
    rejectedDrafts: jsonb("rejected_drafts").$type<RejectedAuthoringDraft[]>()
      .notNull().default(sql`'[]'::jsonb`),
  },
  (table) => [
    check("daily_puzzle_authoring_menu_names_check", sql`(
      (${table.menuName} is null and ${table.menuNameEn} is null)
      or (${table.menuName} ~ '[^[:space:]]' and ${table.menuNameEn} ~ '[^[:space:]]')
    ) is true`),
    check("daily_puzzle_authoring_status_check", sql`${table.status} in ('pending', 'failed', 'draft', 'published', 'occupied')`),
    check("daily_puzzle_authoring_failure_check", sql`(${table.status} = 'failed') = (${table.failure} is not null)`),
    check("daily_puzzle_authoring_puzzle_check", sql`(${table.status} in ('draft', 'published', 'occupied')) = (${table.puzzleId} is not null)`),
    check("daily_puzzle_authoring_lease_check", sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)
      and (${table.leaseToken} is null or ${table.status} = 'pending')`),
    check("daily_puzzle_authoring_image_check", sql`(${table.providerRequestId} is null or ${table.startBody} is not null)
      and (${table.startBody} is null or ${table.recipe} is not null)
      and (${table.status} not in ('draft', 'published') or ${table.providerRequestId} is not null)`),
    check("daily_puzzle_authoring_batch_transport_check", sql`(${table.imageBatchSubmitBody} is null) = (${table.imageBatchSubmitKey} is null)
      and (${table.imageBatchProviderId} is null or ${table.imageBatchSubmitBody} is not null)
      and (${table.imageBatchRetry} is null or ${table.imageBatchProviderId} is not null)`),
    check("daily_puzzle_authoring_review_check", sql`(${table.status} = 'published') =
      (num_nonnulls(${table.reviewEvidence}, ${table.autoPublishedAt}, ${table.adminPublishedAt}) = 1)
      and num_nonnulls(${table.reviewEvidence}, ${table.autoPublishedAt}, ${table.adminPublishedAt}) <= 1
      and (${table.reviewEvidence} is null) = (${table.reviewedAt} is null)`),
    check("daily_puzzle_authoring_icon_jobs_check", sql`(${table.targetImageUrl} is null
      or ((${table.pixelModel} is not null or ${table.ingredientCatalogVersion} is not null)
        and ${table.providerRequestId} is not null))
      and (${table.ingredientIconJobs} is null or (${table.targetImageUrl} is not null
        and case when jsonb_typeof(${table.ingredientIconJobs}) = 'array'
          then jsonb_array_length(${table.ingredientIconJobs}) = ${sql.raw(String(INGREDIENT_CANDIDATE_COUNT))} else false end))`),
  ],
);

export type DailyPuzzleAuthoring = typeof dailyPuzzleAuthoring.$inferSelect;

export const dailyPuzzleCombinationImages = pgTable(
  "daily_puzzle_combination_images",
  {
    puzzleDate: date("puzzle_date", { mode: "string" }).notNull()
      .references(() => dailyPuzzleAuthoring.puzzleDate, { onDelete: "cascade" }),
    comboKey: varchar("combo_key", { length: SHA256_HEX_LENGTH }).notNull(),
    startBody: text("start_body").notNull(),
    generationId: uuid("generation_id").notNull(),
    generation: integer("generation").notNull().default(1),
    batchRetryAttempt: integer("batch_retry_attempt"),
    confirmedMissing: boolean("confirmed_missing").notNull().default(false),
    replacementBatchId: uuid("replacement_batch_id"),
    submitAttempts: integer("submit_attempts").notNull().default(0),
    firstSubmittedAt: timestamp("first_submitted_at", { withTimezone: true }),
    lastSubmittedAt: timestamp("last_submitted_at", { withTimezone: true }),
    providerRequestId: text("provider_request_id"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    imageUrl: text("image_url"),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull().defaultNow(),
    failure: text("failure").$type<"leesfield_failed" | "leesfield_url">(),
  },
  (table) => [
    primaryKey({ columns: [table.puzzleDate, table.comboKey] }),
    check("daily_puzzle_combination_images_missing_check", sql`not ${table.confirmedMissing}
      or (${table.failure} is not distinct from 'leesfield_failed' and ${table.imageUrl} is null)`),
    check("daily_puzzle_combination_images_ready_check", sql`(${table.imageUrl} is null) = (${table.readyAt} is null)
      and (${table.imageUrl} is null or (${table.providerRequestId} is not null and ${table.failure} is null))`),
  ],
);

export type DailyPuzzleCombinationImage = typeof dailyPuzzleCombinationImages.$inferSelect;

export const ingredientIconCache = pgTable(
  "ingredient_icon_cache",
  {
    pixelModel: text("pixel_model").notNull(),
    ingredientKey: text("ingredient_key").notNull(),
    generationId: uuid("generation_id").notNull().defaultRandom(),
    startBody: text("start_body").notNull(),
    providerRequestId: text("provider_request_id"),
    imageUrl: text("image_url"),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
    failure: text("failure").$type<IconFailure>(),
    leaseToken: uuid("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.pixelModel, table.ingredientKey] }),
    check("ingredient_icon_cache_image_check", sql`${table.imageUrl} is null
      or (${table.providerRequestId} is not null and ${table.failure} is null)`),
    check("ingredient_icon_cache_lease_check", sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)
      and (${table.leaseToken} is null or (${table.imageUrl} is null and ${table.failure} is null))`),
  ],
);

export const ingredientCatalog = pgTable(
  "ingredient_catalog",
  {
    key: text("key").primaryKey(),
    label: text("label").notNull().unique(),
    pixelPrompt: text("pixel_prompt").notNull().unique(),
    legacyAliases: text("legacy_aliases").array().notNull().default(sql`'{}'::text[]`),
  },
  (table) => [
    check("ingredient_catalog_key_check", sql`${table.key} ~ '^[a-z]+(-[a-z0-9]+)*$'`),
    check("ingredient_catalog_label_check", sql`char_length(${table.label}) between 1 and ${sql.raw(String(LEGACY_PIXEL_INGREDIENT_LABEL_MAX_LENGTH))}`),
    check("ingredient_catalog_prompt_check", sql`char_length(${table.pixelPrompt}) <= ${sql.raw(String(LEGACY_PIXEL_INGREDIENT_PROMPT_MAX_LENGTH))}
      and ${table.pixelPrompt} ~ '^[a-z]+([ -][a-z]+)*$'`),
  ],
);

export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: uuid("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("admin_sessions_expires_at_idx").on(table.expiresAt)],
);

// Drizzle still tracks this table for rollback to the previous login limiter.
export const adminLoginLimits = pgTable("admin_login_limits", {
  scope: text("scope").primaryKey(),
  attempts: integer("attempts").notNull(),
  resetsAt: timestamp("resets_at", { withTimezone: true }).notNull(),
});

export const requestRateLimits = pgTable(
  "request_rate_limits",
  {
    scope: text("scope").notNull(),
    clientKey: text("client_key").notNull(),
    attempts: integer("attempts").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scope, table.clientKey] }),
    index("request_rate_limits_expires_at_idx").on(table.expiresAt),
    check("request_rate_limits_client_key_check", sql`${table.clientKey} ~ '^[0-9a-f]{64}$'`),
    check("request_rate_limits_attempts_check", sql`${table.attempts} > 0`),
  ],
);

export type PuzzleImageRepair = {
  id: string;
  generationId: string;
  body: string;
  key: string;
  comboKeys: string[];
  replacement: boolean;
  deadlineAt: string;
  batchId?: string;
  retry?: ImageBatchRetry;
  attempts?: Record<string, number>;
  failure?: AuthoringFailure;
};

export const dailyPuzzleReviews = pgTable("daily_puzzle_reviews", {
  puzzleDate: date("puzzle_date", { mode: "string" }).primaryKey(),
  version: uuid("version").notNull().defaultRandom(),
  held: boolean("held").notNull().default(false),
  backup: jsonb("backup").$type<PuzzleReviewBackup>(),
  repair: jsonb("repair").$type<PuzzleImageRepair>(),
  assetChecks: jsonb("asset_checks").$type<PuzzleAssetCheck[]>(),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
  leaseToken: uuid("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
}, (table) => [
  check("daily_puzzle_reviews_hold_check", sql`${table.held} or (${table.backup} is null and ${table.repair} is null)`),
  check("daily_puzzle_reviews_lease_check", sql`(${table.leaseToken} is null) = (${table.leaseUntil} is null)
    and (${table.repair} is not null or (${table.leaseToken} is null and ${table.nextCheckAt} is null))`),
]);

type JsonDates<T> = { [K in keyof T]: T[K] extends Date | null ? Exclude<T[K], Date> | string : T[K] };
export type PuzzleReviewBackup = {
  job: Omit<JsonDates<DailyPuzzleAuthoring>, "visualReview"> &
    Partial<Pick<DailyPuzzleAuthoring, "visualReview">>;
  puzzle: Omit<JsonDates<DailyPuzzle>, "ingredientCatalogVersion"> &
    Partial<Pick<DailyPuzzle, "ingredientCatalogVersion">>;
  images: JsonDates<DailyPuzzleCombinationImage>[];
  cache: JsonDates<typeof imageCache.$inferSelect>[];
};

export const dailyPuzzleReviewEvents = pgTable("daily_puzzle_review_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  puzzleDate: date("puzzle_date", { mode: "string" }).notNull()
    .references(() => dailyPuzzleReviews.puzzleDate, { onDelete: "cascade" }),
  action: text("action").notNull(),
  success: boolean("success").notNull(),
  reason: text("reason"),
  generationId: uuid("generation_id"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("daily_puzzle_review_events_date_time").on(table.puzzleDate, table.occurredAt)]);

// Only the active slot uses the worker's private staging schema. Ready slots are immutable snapshots.
export const puzzleReserves = pgTable("puzzle_reserves", {
  slot: integer("slot").primaryKey(),
  state: text("state").$type<"empty" | "preparing" | "ready">().notNull().default("empty"),
  submissionDate: date("submission_date", { mode: "string" }),
  source: jsonb("source").$type<LlmMenuSource>(),
  snapshot: jsonb("snapshot").$type<PuzzleReviewBackup>(),
  readyAt: timestamp("ready_at", { withTimezone: true }),
  reservedFor: date("reserved_for", { mode: "string" }),
  leaseToken: uuid("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  failures: integer("failures").notNull().default(0),
  failure: text("failure"),
}, (table) => [
  check("puzzle_reserves_slot_check", sql`${table.slot} between 1 and 3`),
  check("puzzle_reserves_state_check", sql`${table.state} in ('empty', 'preparing', 'ready')
    and (${table.submissionDate} is null) = (${table.state} = 'empty')
    and (${table.snapshot} is not null) = (${table.state} = 'ready')
    and (${table.readyAt} is not null) = (${table.state} = 'ready')
    and (${table.reservedFor} is null or ${table.state} = 'ready')
    and (${table.leaseToken} is null) = (${table.leaseUntil} is null)
    and (${table.leaseToken} is null or ${table.state} = 'preparing')`),
  uniqueIndex("puzzle_reserves_one_preparing").on(table.state).where(sql`${table.state} = 'preparing'`),
  uniqueIndex("puzzle_reserves_one_per_date").on(table.reservedFor),
]);

export const dailyPuzzleFallbacks = pgTable("daily_puzzle_fallbacks", {
  puzzleDate: date("puzzle_date", { mode: "string" }).primaryKey(),
  reason: text("reason").notNull(),
  detectedAt: timestamp("detected_at", { withTimezone: true }).notNull(),
  shortageAt: timestamp("shortage_at", { withTimezone: true }),
  reservedAt: timestamp("reserved_at", { withTimezone: true }),
  assignedAt: timestamp("assigned_at", { withTimezone: true }),
  slot: integer("slot"),
  originalRevision: integer("original_revision"),
  originalMenu: jsonb("original_menu").$type<DishNames>(),
  originalJob: jsonb("original_job").$type<PuzzleReviewBackup["job"]>(),
  finalMenu: jsonb("final_menu").$type<DishNames>(),
  puzzleId: uuid("puzzle_id"),
  submissionDate: date("submission_date", { mode: "string" }),
});
