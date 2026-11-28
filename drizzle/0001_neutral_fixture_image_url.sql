UPDATE "daily_puzzles"
SET "target_image_url" = '/fixture-target.svg'
WHERE "target_image_url" = '/fixture-bibimbap.svg'
  AND "internal_menu_name" = 'fixture-beef-bibimbap'
  AND "generation_seed" = 20261128;
