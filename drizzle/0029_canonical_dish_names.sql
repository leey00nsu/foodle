CREATE FUNCTION foodle_menu_names_present(value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(jsonb_typeof(value->'menuName') = 'string' AND value->>'menuName' ~ '[^[:space:]]'
    AND jsonb_typeof(value->'menuNameEn') = 'string' AND value->>'menuNameEn' ~ '[^[:space:]]', false)
$$;
--> statement-breakpoint
CREATE FUNCTION foodle_menu_source_has_names(value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT value IS NULL OR value = 'null'::jsonb OR
    (foodle_menu_names_present(value) AND NOT value ? 'aliases')
$$;
--> statement-breakpoint
CREATE FUNCTION foodle_authoring_has_menu_names(
  name_ko text, name_en text, source jsonb, recipe jsonb, blueprint jsonb, recovery jsonb, rejected jsonb
) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT foodle_menu_source_has_names(source)
    AND (
      (name_ko IS NULL AND name_en IS NULL AND (
        coalesce(jsonb_typeof(source), 'null') = 'null' AND coalesce(jsonb_typeof(recipe), 'null') = 'null'
        AND coalesce(jsonb_typeof(blueprint), 'null') = 'null' AND recovery->'current'->>'menuId' IS NULL
      )) OR coalesce(name_ko ~ '[^[:space:]]' AND name_en ~ '[^[:space:]]', false)
    )
    AND CASE WHEN jsonb_typeof(rejected) = 'array' THEN NOT EXISTS (
      SELECT FROM jsonb_array_elements(rejected) AS entries(entry)
      WHERE NOT foodle_menu_names_present(entry) OR NOT foodle_menu_source_has_names(entry->'recipeSource')
    ) ELSE false END
$$;
--> statement-breakpoint
CREATE FUNCTION foodle_dish_names_ready() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT NOT (
    EXISTS (SELECT FROM daily_puzzles WHERE menu_name IS NULL OR menu_name_en IS NULL)
    OR EXISTS (SELECT FROM daily_menu_plan_revisions WHERE menu_name_en IS NULL OR NOT foodle_menu_source_has_names(source))
    OR EXISTS (SELECT FROM daily_puzzle_authoring WHERE NOT foodle_authoring_has_menu_names(
      menu_name, menu_name_en, recipe_source, recipe, blueprint, blueprint_recovery, rejected_drafts
    ))
    OR EXISTS (SELECT FROM daily_puzzle_reviews WHERE backup IS NOT NULL AND (
      NOT foodle_menu_names_present(backup->'puzzle') OR NOT foodle_authoring_has_menu_names(
        backup->'job'->>'menuName', backup->'job'->>'menuNameEn', backup->'job'->'recipeSource',
        backup->'job'->'recipe', backup->'job'->'blueprint', backup->'job'->'blueprintRecovery',
        backup->'job'->'rejectedDrafts'
      )
    ))
  )
$$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT foodle_dish_names_ready() THEN
    RAISE EXCEPTION 'DISH_NAMES_BACKFILL_REQUIRED';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "daily_menu_plan_revisions" ALTER COLUMN "menu_name_en" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ALTER COLUMN "menu_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_puzzles" ALTER COLUMN "menu_name_en" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "daily_menu_plan_revisions" ADD CONSTRAINT "daily_menu_plan_revisions_menu_names_check" CHECK ("daily_menu_plan_revisions"."menu_name" ~ '[^[:space:]]' and "daily_menu_plan_revisions"."menu_name_en" ~ '[^[:space:]]');--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD CONSTRAINT "daily_puzzle_authoring_menu_names_check" CHECK ((
      ("daily_puzzle_authoring"."menu_name" is null and "daily_puzzle_authoring"."menu_name_en" is null)
      or ("daily_puzzle_authoring"."menu_name" ~ '[^[:space:]]' and "daily_puzzle_authoring"."menu_name_en" ~ '[^[:space:]]')
    ) is true);--> statement-breakpoint
ALTER TABLE "daily_puzzles" ADD CONSTRAINT "daily_puzzles_menu_names_check" CHECK ("daily_puzzles"."menu_name" ~ '[^[:space:]]' and "daily_puzzles"."menu_name_en" ~ '[^[:space:]]');
