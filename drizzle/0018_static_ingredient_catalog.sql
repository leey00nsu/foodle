ALTER TABLE "daily_puzzle_authoring" DROP CONSTRAINT "daily_puzzle_authoring_icon_jobs_check";--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "ingredient_catalog_version" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD CONSTRAINT "daily_puzzle_authoring_icon_jobs_check" CHECK (("daily_puzzle_authoring"."target_image_url" is null
      or (("daily_puzzle_authoring"."pixel_model" is not null or "daily_puzzle_authoring"."ingredient_catalog_version" is not null)
        and "daily_puzzle_authoring"."provider_request_id" is not null))
      and ("daily_puzzle_authoring"."ingredient_icon_jobs" is null or ("daily_puzzle_authoring"."target_image_url" is not null
        and case when jsonb_typeof("daily_puzzle_authoring"."ingredient_icon_jobs") = 'array'
          then jsonb_array_length("daily_puzzle_authoring"."ingredient_icon_jobs") = 12 else false end)));