CREATE TABLE "result_feedback" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"puzzle_id" uuid NOT NULL,
	"message" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "result_feedback" ADD CONSTRAINT "result_feedback_puzzle_id_daily_puzzles_id_fk" FOREIGN KEY ("puzzle_id") REFERENCES "public"."daily_puzzles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "result_feedback_puzzle_idx" ON "result_feedback" USING btree ("puzzle_id");--> statement-breakpoint
CREATE INDEX "result_feedback_received_idx" ON "result_feedback" USING btree ("received_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);
