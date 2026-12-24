DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'people'
      AND field IN ('title','suffix','weca_id','life_status','christian_experience',
                    'water_baptism_date','water_baptism_note','music_profile');
  END IF;
END $$;

DROP INDEX IF EXISTS people_weca_id_idx;
DROP INDEX IF EXISTS people_life_status_idx;
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_life_status_check;
ALTER TABLE people DROP COLUMN IF EXISTS music_profile;
ALTER TABLE people DROP COLUMN IF EXISTS water_baptism_note;
ALTER TABLE people DROP COLUMN IF EXISTS water_baptism_date;
ALTER TABLE people DROP COLUMN IF EXISTS christian_experience;
ALTER TABLE people DROP COLUMN IF EXISTS life_status;
ALTER TABLE people DROP COLUMN IF EXISTS weca_id;
ALTER TABLE people DROP COLUMN IF EXISTS suffix;
ALTER TABLE people DROP COLUMN IF EXISTS title;
