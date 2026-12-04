CREATE TABLE "request_rate_limits" (
	"scope" text NOT NULL,
	"client_key" text NOT NULL,
	"attempts" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "request_rate_limits_scope_client_key_pk" PRIMARY KEY("scope","client_key"),
	CONSTRAINT "request_rate_limits_client_key_check" CHECK ("request_rate_limits"."client_key" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "request_rate_limits_attempts_check" CHECK ("request_rate_limits"."attempts" > 0)
);
--> statement-breakpoint
CREATE INDEX "request_rate_limits_expires_at_idx" ON "request_rate_limits" USING btree ("expires_at");