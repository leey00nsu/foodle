CREATE TABLE "image_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"puzzle_id" uuid NOT NULL,
	"combo_key" varchar(64) NOT NULL,
	"generation_id" uuid NOT NULL,
	"status" text NOT NULL,
	"image_url" text,
	"provider_request_id" text,
	"use_count" integer DEFAULT 0 NOT NULL,
	"start_body" text,
	"deadline_at" timestamp with time zone NOT NULL,
	"next_check_at" timestamp with time zone NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	CONSTRAINT "image_cache_status_check" CHECK ("image_cache"."status" in ('pending', 'ready', 'failed')),
	CONSTRAINT "image_cache_ready_check" CHECK (("image_cache"."status" = 'ready') = ("image_cache"."image_url" is not null)
      and ("image_cache"."status" <> 'ready' or "image_cache"."provider_request_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "pending_cooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"client_submission_id" uuid NOT NULL,
	"selections" jsonb NOT NULL,
	"cache_id" uuid NOT NULL,
	"generation_id" uuid NOT NULL,
	"failed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "generation_model" text;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "generation_output" jsonb;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "option_prompts" jsonb;--> statement-breakpoint
ALTER TABLE "image_cache" ADD CONSTRAINT "image_cache_puzzle_id_daily_puzzles_id_fk" FOREIGN KEY ("puzzle_id") REFERENCES "public"."daily_puzzles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_cooks" ADD CONSTRAINT "pending_cooks_session_id_game_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_cooks" ADD CONSTRAINT "pending_cooks_cache_id_image_cache_id_fk" FOREIGN KEY ("cache_id") REFERENCES "public"."image_cache"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "image_cache_puzzle_combo_unique" ON "image_cache" USING btree ("puzzle_id","combo_key");--> statement-breakpoint
CREATE UNIQUE INDEX "pending_cooks_session_submission_unique" ON "pending_cooks" USING btree ("session_id","client_submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pending_cooks_session_active_unique" ON "pending_cooks" USING btree ("session_id") WHERE not "pending_cooks"."failed";--> statement-breakpoint
CREATE INDEX "pending_cooks_cache_generation_idx" ON "pending_cooks" USING btree ("cache_id","generation_id");
--> statement-breakpoint
UPDATE "daily_puzzles"
SET "generation_model" = 'viggle-qwen-image-2.1-viggle-turbo',
    "generation_prompt" = 'A realistic overhead food photograph of a single plated meal, soft daylight, neutral tabletop',
    "generation_output" = '{"size_label":"16:9 · 1376×768 (1024² area)","custom_width":1376,"custom_height":768,"steps":6,"version":"v0.3"}'::jsonb,
    "option_prompts" = '{"base":{"rice":"steamed white rice","noodle":"thin wheat noodles","bread":"crusty bread","potato":"boiled potatoes","tofu":"firm tofu cubes"},"protein":{"beef":"sliced beef","chicken":"grilled chicken","pork":"sliced pork","shrimp":"cooked shrimp","mushroom":"roasted mushrooms"},"vegetable":{"spinach":"blanched spinach","carrot":"julienned carrots","zucchini":"sliced zucchini","bean-sprout":"bean sprouts","cucumber":"sliced cucumber"},"sauce":{"gochujang":"red gochujang sauce","soy-sauce":"dark soy sauce","doenjang":"fermented soybean paste","chili-oil":"red chili oil","sesame-salt":"toasted sesame salt"},"topping":{"egg":"a fried egg","cheese":"shredded cheese","nori":"shredded nori","scallion":"sliced scallions","nut":"chopped nuts"}}'::jsonb
WHERE "internal_menu_name" = 'fixture-beef-bibimbap'
  AND "generation_seed" = 20261128
  AND "target_image_url" = '/fixture-target.svg'
  AND "generation_prompt" = 'fixture only; no provider request';
