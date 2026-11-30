ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "blueprint_version" text;--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "blueprint" jsonb;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "blueprint_version" text;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD COLUMN "blueprint" jsonb;