-- 0290: require gender on event registrations.
--
-- Every new registration must carry male/female gender so accommodation,
-- badges and reporting do not inherit an unspecified/blank gender. Existing
-- registrations are backfilled from their linked people record when available.

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS gender text;

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_gender_check;
ALTER TABLE event_registrations
  ADD CONSTRAINT event_registrations_gender_check
  CHECK (gender IS NULL OR gender IN ('male', 'female'));

UPDATE event_registrations r
SET gender = p.gender
FROM people p
WHERE r.person = p.id
  AND r.gender IS NULL
  AND p.gender IN ('male', 'female');

COMMENT ON COLUMN event_registrations.gender IS
  'Registrant gender (male/female), required for new registrations; used for accommodation eligibility and badge/bed reporting.';

GRANT SELECT (gender), INSERT (gender), UPDATE (gender)
  ON event_registrations TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'event_registrations', 'gender'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'event_registrations'
      AND field = 'gender'
  );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions p
  SET fields = CASE
    WHEN p.fields IS NULL OR p.fields = '' THEN 'gender'
    ELSE p.fields || ',gender'
  END
  FROM directus_policies pol
  WHERE p.policy = pol.id
    AND pol.name = 'registration_writer'
    AND p.collection = 'event_registrations'
    AND p.action = 'create'
    AND coalesce(p.fields, '') NOT IN ('*', '')
    AND p.fields NOT LIKE '%gender%';
END $$;
