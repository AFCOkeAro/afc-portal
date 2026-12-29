-- 0282: person profile fields (title/suffix/WECA ID, life status, spiritual
-- history, music profile) and grants/metadata. Also adds AVS department
-- linkage helpers? (data only; code derives AVS membership from workers).

ALTER TABLE people ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS suffix text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS weca_id text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS life_status text NOT NULL DEFAULT 'active';
ALTER TABLE people ADD COLUMN IF NOT EXISTS christian_experience text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS water_baptism_date date;
ALTER TABLE people ADD COLUMN IF NOT EXISTS water_baptism_note text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS music_profile jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE people DROP CONSTRAINT IF EXISTS people_life_status_check;
ALTER TABLE people ADD CONSTRAINT people_life_status_check
  CHECK (life_status IN ('active','disciplined','away','sick','maternity','deceased'));

UPDATE people SET life_status = 'disciplined'
 WHERE status = 'disciplined' AND life_status = 'active';
UPDATE people SET life_status = 'deceased'
 WHERE status = 'deceased' AND life_status = 'active';

CREATE INDEX IF NOT EXISTS people_weca_id_idx ON people (weca_id) WHERE weca_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS people_life_status_idx ON people (life_status);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT (title, suffix, weca_id, life_status,
      christian_experience, water_baptism_date, water_baptism_note, music_profile),
      INSERT (title, suffix, weca_id, life_status,
      christian_experience, water_baptism_date, water_baptism_note, music_profile),
      UPDATE (title, suffix, weca_id, life_status,
      christian_experience, water_baptism_date, water_baptism_note, music_profile)
      ON people TO directus_app;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'people', v.field FROM (VALUES
    ('title'),('suffix'),('weca_id'),('life_status'),('christian_experience'),
    ('water_baptism_date'),('water_baptism_note'),('music_profile')
  ) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'people' AND f.field = v.field
  );
END $$;
