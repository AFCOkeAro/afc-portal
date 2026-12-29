ALTER TABLE event_registrations DROP COLUMN IF EXISTS team_role;

DO $$
DECLARE
  col text;
BEGIN
  FOREACH col IN ARRAY ARRAY[
    'preferred_name', 'marriage_date', 'locality', 'sub_location'
  ] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.table_name = 'people'
         AND c.column_name = col
    ) THEN
      EXECUTE format('REVOKE INSERT (%I) ON people FROM directus_app', col);
      EXECUTE format('REVOKE UPDATE (%I) ON people FROM directus_app', col);
    END IF;
  END LOOP;
END $$;
