-- 0088: primary/secondary class sub-fields (owner clarification 2026-12-02).
--
-- The education picker's bracketed text was a description of sub-fields, not
-- part of the option label. Primary and Secondary now ask for the class/level
-- explicitly; the other stages already have their sub-fields.

ALTER TABLE people
  ADD COLUMN IF NOT EXISTS primary_level text,
  ADD COLUMN IF NOT EXISTS secondary_level text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_primary_level_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_primary_level_valid
      CHECK (primary_level IS NULL OR primary_level IN
        ('basic_1','basic_2','basic_3','basic_4','basic_5','basic_6',
         'basic_7','basic_8','basic_9'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_secondary_level_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_secondary_level_valid
      CHECK (secondary_level IS NULL OR secondary_level IN
        ('upper_basic_1','upper_basic_2','upper_basic_3'));
  END IF;
END $$;

GRANT INSERT (primary_level, secondary_level) ON people TO directus_app;
GRANT UPDATE (primary_level, secondary_level) ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0088 Directus field metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='people' AND field='primary_level') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('people','primary_level','select-dropdown',
      '{"choices":[{"text":"Basic 1","value":"basic_1"},{"text":"Basic 2","value":"basic_2"},{"text":"Basic 3","value":"basic_3"},{"text":"Basic 4","value":"basic_4"},{"text":"Basic 5","value":"basic_5"},{"text":"Basic 6","value":"basic_6"},{"text":"Basic 7","value":"basic_7"},{"text":"Basic 8","value":"basic_8"},{"text":"Basic 9","value":"basic_9"}]}'::jsonb,
      false, false, 66, 'half', 'AFC-1356 primary class.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='people' AND field='secondary_level') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('people','secondary_level','select-dropdown',
      '{"choices":[{"text":"Upper Basic 1","value":"upper_basic_1"},{"text":"Upper Basic 2","value":"upper_basic_2"},{"text":"Upper Basic 3","value":"upper_basic_3"}]}'::jsonb,
      false, false, 67, 'half', 'AFC-1356 secondary class.');
  END IF;
END $$;
