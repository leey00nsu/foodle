CREATE TABLE "daily_puzzle_authoring" (
	"puzzle_date" date PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"puzzle_id" uuid,
	"openai_model" text NOT NULL,
	"recipe" jsonb,
	"generation_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"generation_model" text NOT NULL,
	"generation_seed" integer NOT NULL,
	"generation_output" jsonb NOT NULL,
	"start_body" text,
	"provider_request_id" text,
	"failure" text,
	"next_check_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"review_evidence" jsonb,
	"reviewed_at" timestamp with time zone,
	CONSTRAINT "daily_puzzle_authoring_status_check" CHECK ("daily_puzzle_authoring"."status" in ('pending', 'failed', 'draft', 'published', 'occupied')),
	CONSTRAINT "daily_puzzle_authoring_failure_check" CHECK (("daily_puzzle_authoring"."status" = 'failed') = ("daily_puzzle_authoring"."failure" is not null)),
	CONSTRAINT "daily_puzzle_authoring_puzzle_check" CHECK (("daily_puzzle_authoring"."status" in ('draft', 'published', 'occupied')) = ("daily_puzzle_authoring"."puzzle_id" is not null)),
	CONSTRAINT "daily_puzzle_authoring_lease_check" CHECK (("daily_puzzle_authoring"."lease_token" is null) = ("daily_puzzle_authoring"."lease_until" is null)
      and ("daily_puzzle_authoring"."lease_token" is null or "daily_puzzle_authoring"."status" = 'pending')),
	CONSTRAINT "daily_puzzle_authoring_image_check" CHECK (("daily_puzzle_authoring"."provider_request_id" is null or "daily_puzzle_authoring"."start_body" is not null)
      and ("daily_puzzle_authoring"."start_body" is null or "daily_puzzle_authoring"."recipe" is not null)
      and ("daily_puzzle_authoring"."status" not in ('draft', 'published') or "daily_puzzle_authoring"."provider_request_id" is not null)),
	CONSTRAINT "daily_puzzle_authoring_review_check" CHECK (("daily_puzzle_authoring"."status" = 'published') = ("daily_puzzle_authoring"."review_evidence" is not null)
      and ("daily_puzzle_authoring"."review_evidence" is null) = ("daily_puzzle_authoring"."reviewed_at" is null))
);
--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD CONSTRAINT "daily_puzzle_authoring_puzzle_id_daily_puzzles_id_fk" FOREIGN KEY ("puzzle_id") REFERENCES "public"."daily_puzzles"("id") ON DELETE no action ON UPDATE no action;