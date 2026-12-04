CREATE TABLE "daily_puzzle_review_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"puzzle_date" date NOT NULL,
	"action" text NOT NULL,
	"success" boolean NOT NULL,
	"reason" text,
	"generation_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_puzzle_reviews" (
	"puzzle_date" date PRIMARY KEY NOT NULL,
	"version" uuid DEFAULT gen_random_uuid() NOT NULL,
	"held" boolean DEFAULT false NOT NULL,
	"backup" jsonb,
	"repair" jsonb,
	"asset_checks" jsonb,
	"next_check_at" timestamp with time zone,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	CONSTRAINT "daily_puzzle_reviews_hold_check" CHECK ("daily_puzzle_reviews"."held" or ("daily_puzzle_reviews"."backup" is null and "daily_puzzle_reviews"."repair" is null)),
	CONSTRAINT "daily_puzzle_reviews_lease_check" CHECK (("daily_puzzle_reviews"."lease_token" is null) = ("daily_puzzle_reviews"."lease_until" is null)
    and ("daily_puzzle_reviews"."repair" is not null or ("daily_puzzle_reviews"."lease_token" is null and "daily_puzzle_reviews"."next_check_at" is null)))
);
--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" DROP CONSTRAINT "daily_puzzle_authoring_review_check";--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "admin_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_puzzle_combination_images" ADD COLUMN "confirmed_missing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_puzzle_combination_images" ADD COLUMN "replacement_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "daily_puzzle_review_events" ADD CONSTRAINT "daily_puzzle_review_events_puzzle_date_daily_puzzle_reviews_puzzle_date_fk" FOREIGN KEY ("puzzle_date") REFERENCES "public"."daily_puzzle_reviews"("puzzle_date") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "daily_puzzle_review_events_date_time" ON "daily_puzzle_review_events" USING btree ("puzzle_date","occurred_at");--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD CONSTRAINT "daily_puzzle_authoring_review_check" CHECK (("daily_puzzle_authoring"."status" = 'published') =
      (num_nonnulls("daily_puzzle_authoring"."review_evidence", "daily_puzzle_authoring"."auto_published_at", "daily_puzzle_authoring"."admin_published_at") = 1)
      and num_nonnulls("daily_puzzle_authoring"."review_evidence", "daily_puzzle_authoring"."auto_published_at", "daily_puzzle_authoring"."admin_published_at") <= 1
      and ("daily_puzzle_authoring"."review_evidence" is null) = ("daily_puzzle_authoring"."reviewed_at" is null));--> statement-breakpoint
ALTER TABLE "daily_puzzle_combination_images" ADD CONSTRAINT "daily_puzzle_combination_images_missing_check" CHECK (not "daily_puzzle_combination_images"."confirmed_missing"
      or ("daily_puzzle_combination_images"."failure" is not distinct from 'leesfield_failed' and "daily_puzzle_combination_images"."image_url" is null));
--> statement-breakpoint
CREATE FUNCTION touch_daily_puzzle_authoring() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER daily_puzzle_authoring_updated_at BEFORE UPDATE ON daily_puzzle_authoring
FOR EACH ROW EXECUTE FUNCTION touch_daily_puzzle_authoring();
