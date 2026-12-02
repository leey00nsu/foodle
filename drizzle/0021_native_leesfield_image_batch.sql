ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_batch_submit_body" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_batch_submit_key" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_batch_provider_id" uuid;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "image_batch_retry" jsonb;--> statement-breakpoint
ALTER TABLE "daily_puzzle_combination_images" ADD COLUMN "batch_retry_attempt" integer;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD CONSTRAINT "daily_puzzle_authoring_batch_transport_check" CHECK (("daily_puzzle_authoring"."image_batch_submit_body" is null) = ("daily_puzzle_authoring"."image_batch_submit_key" is null)
      and ("daily_puzzle_authoring"."image_batch_provider_id" is null or "daily_puzzle_authoring"."image_batch_submit_body" is not null)
      and ("daily_puzzle_authoring"."image_batch_retry" is null or "daily_puzzle_authoring"."image_batch_provider_id" is not null));