-- Rollback for 0087. The new columns are additive profile data; dropping them
-- is the reversal. Existing rows lose only the newly collected values.
DROP INDEX IF EXISTS people_member_origin_idx;

ALTER TABLE people
  DROP COLUMN IF EXISTS alternate_phone,
  DROP COLUMN IF EXISTS address_house_number,
  DROP COLUMN IF EXISTS address_street,
  DROP COLUMN IF EXISTS address_bus_stop,
  DROP COLUMN IF EXISTS address_landmark,
  DROP COLUMN IF EXISTS address_lga,
  DROP COLUMN IF EXISTS address_city,
  DROP COLUMN IF EXISTS address_state,
  DROP COLUMN IF EXISTS address_country,
  DROP COLUMN IF EXISTS address_latitude,
  DROP COLUMN IF EXISTS address_longitude,
  DROP COLUMN IF EXISTS years_experience,
  DROP COLUMN IF EXISTS secondary_department,
  DROP COLUMN IF EXISTS post_secondary_status,
  DROP COLUMN IF EXISTS undergraduate_level,
  DROP COLUMN IF EXISTS admission_year,
  DROP COLUMN IF EXISTS course_of_study,
  DROP COLUMN IF EXISTS graduation_year,
  DROP COLUMN IF EXISTS post_tertiary_status,
  DROP COLUMN IF EXISTS member_origin,
  DROP COLUMN IF EXISTS other_area,
  DROP COLUMN IF EXISTS other_branch;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0087 Directus field metadata removal: directus_fields not present.';
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection='people'
     AND field IN ('alternate_phone','address_house_number','address_street',
       'address_bus_stop','address_landmark','address_lga','address_city',
       'address_state','address_country','years_experience',
       'secondary_department','post_secondary_status','undergraduate_level',
       'admission_year','course_of_study','graduation_year',
       'post_tertiary_status','member_origin','other_area','other_branch');
END $$;
