ALTER TABLE "daily_puzzle_authoring" DROP CONSTRAINT "daily_puzzle_authoring_review_check";--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "auto_published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD CONSTRAINT "daily_puzzle_authoring_review_check" CHECK (("daily_puzzle_authoring"."status" = 'published') =
      ("daily_puzzle_authoring"."review_evidence" is not null or "daily_puzzle_authoring"."auto_published_at" is not null)
      and ("daily_puzzle_authoring"."review_evidence" is null) = ("daily_puzzle_authoring"."reviewed_at" is null)
      and ("daily_puzzle_authoring"."review_evidence" is null or "daily_puzzle_authoring"."auto_published_at" is null));