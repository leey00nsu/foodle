CREATE TABLE "daily_menu_plan_revisions" (
	"puzzle_date" date NOT NULL,
	"revision" integer NOT NULL,
	"menu_id" text,
	"menu_name" text NOT NULL,
	"source" jsonb,
	"selected_by" text NOT NULL,
	"selected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_menu_plan_revisions_puzzle_date_revision_pk" PRIMARY KEY("puzzle_date","revision"),
	CONSTRAINT "daily_menu_plan_revisions_value_check" CHECK ("daily_menu_plan_revisions"."revision" > 0 and
    "daily_menu_plan_revisions"."selected_by" in ('automatic', 'recommended', 'direct', 'existing') and
    ("daily_menu_plan_revisions"."selected_by" = 'existing' or ("daily_menu_plan_revisions"."source" is not null and "daily_menu_plan_revisions"."menu_id" is not null)))
);
--> statement-breakpoint
CREATE TABLE "daily_menu_plans" (
	"puzzle_date" date PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"failure" text,
	"worker_attempted_at" timestamp with time zone,
	CONSTRAINT "daily_menu_plans_revision_check" CHECK ("daily_menu_plans"."revision" >= 0),
	CONSTRAINT "daily_menu_plans_failure_check" CHECK ("daily_menu_plans"."failure" is null or
    ("daily_menu_plans"."revision" = 0 and "daily_menu_plans"."failure" = 'menu_unavailable'))
);
--> statement-breakpoint
CREATE TABLE "daily_puzzle_readiness" (
	"puzzle_date" date PRIMARY KEY NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	CONSTRAINT "daily_puzzle_readiness_status_check" CHECK ("daily_puzzle_readiness"."status" in
    ('pending', 'failed', 'draft', 'published', 'occupied', 'missing') and
    ("daily_puzzle_readiness"."status" = 'published') = ("daily_puzzle_readiness"."reason" is null))
);
--> statement-breakpoint
ALTER TABLE "daily_puzzle_authoring" ADD COLUMN "menu_plan_revision" integer;--> statement-breakpoint
ALTER TABLE "daily_menu_plan_revisions" ADD CONSTRAINT "daily_menu_plan_revisions_puzzle_date_daily_menu_plans_puzzle_date_fk" FOREIGN KEY ("puzzle_date") REFERENCES "public"."daily_menu_plans"("puzzle_date") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
WITH existing_menus AS (
  SELECT coalesce(p.puzzle_date, j.puzzle_date) AS puzzle_date,
    coalesce(p.answer_recipe->>'title', p.internal_menu_name, j.recipe_source->>'menuName',
      j.recipe->'answerRecipe'->>'title', j.blueprint_recovery->'current'->>'menuId') AS menu_name,
    coalesce(j.recipe_source->>'id', j.blueprint_recovery->'current'->>'menuId', p.internal_menu_name) AS menu_id,
    j.recipe_source AS source
  FROM daily_puzzles p
  FULL JOIN daily_puzzle_authoring j ON p.puzzle_date = j.puzzle_date AND j.puzzle_id = p.id
  WHERE p.puzzle_date IS NOT NULL OR NOT EXISTS (
    SELECT 1 FROM daily_puzzles occupied WHERE occupied.puzzle_date = j.puzzle_date
  )
), imported AS (
  INSERT INTO daily_menu_plans (puzzle_date, revision)
    SELECT puzzle_date, 1 FROM existing_menus WHERE menu_name IS NOT NULL
    RETURNING puzzle_date, revision
)
INSERT INTO daily_menu_plan_revisions (puzzle_date, revision, menu_id, menu_name, source, selected_by)
SELECT imported.puzzle_date, imported.revision, menu_id, menu_name, source, 'existing'
FROM imported JOIN existing_menus USING (puzzle_date);
