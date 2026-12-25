-- Rollback for 0290_registration_gender.sql.

ALTER TABLE event_registrations
  DROP CONSTRAINT IF EXISTS event_registrations_gender_check;
ALTER TABLE event_registrations
  DROP COLUMN IF EXISTS gender;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'event_registrations'
      AND field = 'gender';
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL
     AND to_regclass('public.directus_policies') IS NOT NULL THEN
    UPDATE directus_permissions p
    SET fields = replace(p.fields, ',gender', '')
    FROM directus_policies pol
    WHERE p.policy = pol.id
      AND pol.name = 'registration_writer'
      AND p.collection = 'event_registrations'
      AND p.action = 'create'
      AND p.fields LIKE '%gender%';
  END IF;
END $$;
