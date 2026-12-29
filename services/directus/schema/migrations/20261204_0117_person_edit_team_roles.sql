-- 0117: person-edit grants and team room roles.
--
-- The staff People form writes preferred_name, marriage_date, locality and
-- sub_location, but the runtime role never received INSERT/UPDATE grants for
-- them. Saving a person therefore failed with 42501. Grant exactly those four
-- columns when they exist (preferred_name is part of the base People shape on
-- production; the older scratch schema may not carry it).
--
-- Teams also need a leader and assistant chosen from the participants. One
-- role per registration; the route clears the previous holder when a new one
-- is chosen.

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
      EXECUTE format('GRANT INSERT (%I) ON people TO directus_app', col);
      EXECUTE format('GRANT UPDATE (%I) ON people TO directus_app', col);
    END IF;
  END LOOP;
END $$;

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS team_role text NOT NULL DEFAULT 'member'
  CHECK (team_role IN ('member', 'leader', 'assistant'));

GRANT SELECT (team_role) ON event_registrations TO directus_app;
GRANT UPDATE (team_role) ON event_registrations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'event_registrations' AND field = 'team_role'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('event_registrations', 'team_role', 'select-dropdown', '{}'::jsonb, false, false, 67, 'half',
       'Team leader, assistant or member.');
  END IF;
END $$;
