CREATE TABLE "daily_puzzle_combination_images" (
	"puzzle_date" date NOT NULL,
	"combo_key" varchar(64) NOT NULL,
	"start_body" text NOT NULL,
	"generation_id" uuid NOT NULL,
	"generation" integer DEFAULT 1 NOT NULL,
	"submit_attempts" integer DEFAULT 0 NOT NULL,
	"first_submitted_at" timestamp with time zone,
	"last_submitted_at" timestamp with time zone,
	"provider_request_id" text,
	"accepted_at" timestamp with time zone,
	"image_url" text,
	"ready_at" timestamp with time zone,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"failure" text,
	CONSTRAINT "daily_puzzle_combination_images_puzzle_date_combo_key_pk" PRIMARY KEY("puzzle_date","combo_key"),
	CONSTRAINT "daily_puzzle_combination_images_ready_check" CHECK (("daily_puzzle_combination_images"."image_url" is null) = ("daily_puzzle_combination_images"."ready_at" is null)
      and ("daily_puzzle_combination_images"."image_url" is null or ("daily_puzzle_combination_images"."provider_request_id" is not null and "daily_puzzle_combination_images"."failure" is null)))
);
--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_project_id" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_batch_model_id" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_next_submit_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "blueprint_saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_batch_ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_mode" text;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "image_mode" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_combination_images" ADD CONSTRAINT "daily_puzzle_combination_images_puzzle_date_daily_puzzle_authoring_puzzle_date_fk" FOREIGN KEY ("puzzle_date") REFERENCES "public"."daily_puzzle_authoring"("puzzle_date") ON DELETE cascade ON UPDATE no action;