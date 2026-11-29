CREATE TABLE "leaderboard_entries" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"nickname" varchar(20) NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leaderboard_nickname_check" CHECK (char_length("leaderboard_entries"."nickname") between 1 and 20)
);
--> statement-breakpoint
ALTER TABLE "leaderboard_entries" ADD CONSTRAINT "leaderboard_entries_session_id_game_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;