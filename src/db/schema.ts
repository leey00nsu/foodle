import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import type {
  CookResult,
  CookSelection,
  PuzzlePublicData,
  RecipeAnswer,
} from "@/lib/contracts";

import type { ImageOutputProfile, OptionPrompts } from "@/lib/image-profile";

export const dailyPuzzles = pgTable(
  "daily_puzzles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    puzzleDate: date("puzzle_date", { mode: "string" }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    targetImageUrl: text("target_image_url").notNull(),
    publicData: jsonb("public_data").$type<PuzzlePublicData>().notNull(),
    answerRecipe: jsonb("answer_recipe").$type<RecipeAnswer>().notNull(),
    internalMenuName: text("internal_menu_name").notNull(),
    generationPrompt: text("generation_prompt").notNull(),
    generationSeed: integer("generation_seed").notNull(),
    generationModel: text("generation_model"),
    generationOutput: jsonb("generation_output").$type<ImageOutputProfile>(),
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
  ],
);

export const gameSessions = pgTable(
  "game_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    puzzleId: uuid("puzzle_id")
      .notNull()
      .references(() => dailyPuzzles.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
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
    check(
      "game_sessions_attempt_count_check",
      sql`${table.attemptCount} between 0 and 3`,
    ),
    check(
      "game_sessions_stars_check",
      sql`${table.stars} is null or ${table.stars} between 0 and 3`,
    ),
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
      sql`${table.attemptNumber} between 1 and 3`,
    ),
  ],
);

export type DailyPuzzle = typeof dailyPuzzles.$inferSelect;
export type GameSession = typeof gameSessions.$inferSelect;
export type CookAttempt = typeof cookAttempts.$inferSelect;

export const imageCache = pgTable(
  "image_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    puzzleId: uuid("puzzle_id")
      .notNull()
      .references(() => dailyPuzzles.id, { onDelete: "cascade" }),
    comboKey: varchar("combo_key", { length: 64 }).notNull(),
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
