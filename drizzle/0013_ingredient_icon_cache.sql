CREATE TABLE "ingredient_icon_cache" (
	"pixel_model" text NOT NULL,
	"ingredient_key" text NOT NULL,
	"generation_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"start_body" text NOT NULL,
	"provider_request_id" text,
	"image_url" text,
	"next_check_at" timestamp with time zone,
	"failure" text,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	CONSTRAINT "ingredient_icon_cache_pixel_model_ingredient_key_pk" PRIMARY KEY("pixel_model","ingredient_key"),
	CONSTRAINT "ingredient_icon_cache_image_check" CHECK ("ingredient_icon_cache"."image_url" is null
      or ("ingredient_icon_cache"."provider_request_id" is not null and "ingredient_icon_cache"."failure" is null)),
	CONSTRAINT "ingredient_icon_cache_lease_check" CHECK (("ingredient_icon_cache"."lease_token" is null) = ("ingredient_icon_cache"."lease_until" is null)
      and ("ingredient_icon_cache"."lease_token" is null or ("ingredient_icon_cache"."image_url" is null and "ingredient_icon_cache"."failure" is null)))
);
