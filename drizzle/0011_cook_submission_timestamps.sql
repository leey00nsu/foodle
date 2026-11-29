ALTER TABLE "cook_attempts" ADD COLUMN "submitted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pending_cooks" ADD COLUMN "submitted_at" timestamp with time zone;