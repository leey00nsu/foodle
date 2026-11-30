ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "combination_prompt_version" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "combination_prompts" jsonb;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "combination_prompt_version" text;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "combination_prompts" jsonb;