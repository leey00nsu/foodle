CREATE TABLE "generation_limit_buckets" (
	"scope" text NOT NULL,
	"bucket_key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "generation_limit_buckets_scope_bucket_key_window_start_pk" PRIMARY KEY("scope","bucket_key","window_start"),
	CONSTRAINT "generation_limit_bucket_count_check" CHECK ("generation_limit_buckets"."count" > 0)
);
