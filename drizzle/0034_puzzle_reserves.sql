CREATE TABLE "daily_puzzle_fallbacks" (
	"puzzle_date" date PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"detected_at" timestamp with time zone NOT NULL,
	"shortage_at" timestamp with time zone,
	"reserved_at" timestamp with time zone,
	"assigned_at" timestamp with time zone,
	"slot" integer,
	"original_revision" integer,
	"original_menu" jsonb,
	"original_job" jsonb,
	"final_menu" jsonb,
	"puzzle_id" uuid,
	"submission_date" date
);
--> statement-breakpoint
CREATE TABLE "puzzle_reserves" (
	"slot" integer PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'empty' NOT NULL,
	"submission_date" date,
	"source" jsonb,
	"snapshot" jsonb,
	"ready_at" timestamp with time zone,
	"reserved_for" date,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"retry_at" timestamp with time zone,
	"failures" integer DEFAULT 0 NOT NULL,
	"failure" text,
	CONSTRAINT "puzzle_reserves_slot_check" CHECK ("puzzle_reserves"."slot" between 1 and 3),
	CONSTRAINT "puzzle_reserves_state_check" CHECK ("puzzle_reserves"."state" in ('empty', 'preparing', 'ready')
    and ("puzzle_reserves"."submission_date" is null) = ("puzzle_reserves"."state" = 'empty')
    and ("puzzle_reserves"."snapshot" is not null) = ("puzzle_reserves"."state" = 'ready')
    and ("puzzle_reserves"."ready_at" is not null) = ("puzzle_reserves"."state" = 'ready')
    and ("puzzle_reserves"."reserved_for" is null or "puzzle_reserves"."state" = 'ready')
    and ("puzzle_reserves"."lease_token" is null) = ("puzzle_reserves"."lease_until" is null)
    and ("puzzle_reserves"."lease_token" is null or "puzzle_reserves"."state" = 'preparing'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_reserves_one_preparing" ON "puzzle_reserves" USING btree ("state") WHERE "puzzle_reserves"."state" = 'preparing';--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_reserves_one_per_date" ON "puzzle_reserves" USING btree ("reserved_for");
--> statement-breakpoint
INSERT INTO puzzle_reserves (slot) VALUES (1), (2), (3);
--> statement-breakpoint
-- One in-progress set, never on the public search path. Keep these copies in sync
-- when changing the worker's tables. LIKE does not copy foreign keys.
CREATE SCHEMA foodle_reserve;
--> statement-breakpoint
CREATE TABLE foodle_reserve.daily_puzzles (LIKE daily_puzzles INCLUDING ALL);
--> statement-breakpoint
CREATE TABLE foodle_reserve.daily_puzzle_authoring (
  LIKE daily_puzzle_authoring INCLUDING ALL,
  FOREIGN KEY (puzzle_id) REFERENCES foodle_reserve.daily_puzzles(id)
);
--> statement-breakpoint
CREATE TABLE foodle_reserve.daily_puzzle_combination_images (
  LIKE daily_puzzle_combination_images INCLUDING ALL,
  FOREIGN KEY (puzzle_date) REFERENCES foodle_reserve.daily_puzzle_authoring(puzzle_date) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE foodle_reserve.image_cache (
  LIKE image_cache INCLUDING ALL,
  FOREIGN KEY (puzzle_id) REFERENCES foodle_reserve.daily_puzzles(id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE foodle_reserve.daily_menu_plan_revisions (LIKE daily_menu_plan_revisions INCLUDING ALL);
--> statement-breakpoint
CREATE TABLE foodle_reserve.daily_puzzle_reviews (LIKE daily_puzzle_reviews INCLUDING ALL);
