CREATE TABLE "cook_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"client_submission_id" uuid NOT NULL,
	"attempt_number" integer NOT NULL,
	"selections" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cook_attempts_number_check" CHECK ("cook_attempts"."attempt_number" between 1 and 3)
);
--> statement-breakpoint
CREATE TABLE "daily_puzzles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"puzzle_date" date NOT NULL,
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"target_image_url" text NOT NULL,
	"public_data" jsonb NOT NULL,
	"answer_recipe" jsonb NOT NULL,
	"internal_menu_name" text NOT NULL,
	"generation_prompt" text NOT NULL,
	"generation_seed" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_puzzles_status_check" CHECK ("daily_puzzles"."status" in ('draft', 'published'))
);
--> statement-breakpoint
CREATE TABLE "game_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"puzzle_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"success" boolean DEFAULT false NOT NULL,
	"stars" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_sessions_attempt_count_check" CHECK ("game_sessions"."attempt_count" between 0 and 3),
	CONSTRAINT "game_sessions_stars_check" CHECK ("game_sessions"."stars" is null or "game_sessions"."stars" between 0 and 3)
);
--> statement-breakpoint
ALTER TABLE "cook_attempts" ADD CONSTRAINT "cook_attempts_session_id_game_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_puzzle_id_daily_puzzles_id_fk" FOREIGN KEY ("puzzle_id") REFERENCES "public"."daily_puzzles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cook_attempts_session_submission_unique" ON "cook_attempts" USING btree ("session_id","client_submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cook_attempts_session_number_unique" ON "cook_attempts" USING btree ("session_id","attempt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_puzzles_date_unique" ON "daily_puzzles" USING btree ("puzzle_date");--> statement-breakpoint
CREATE UNIQUE INDEX "game_sessions_puzzle_token_unique" ON "game_sessions" USING btree ("puzzle_id","token_hash");--> statement-breakpoint
CREATE INDEX "game_sessions_token_idx" ON "game_sessions" USING btree ("token_hash");