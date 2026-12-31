-- Guarded rollback for 0314: refuse while assistant assignments exist.
DO $$
BEGIN
  IF to_regclass('public.leadership_appointments') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM leadership_appointments
       WHERE assistant_person IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'refusing to roll back 0314: leadership assistant assignments exist';
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'leadership_appointments'
      AND field = 'assistant_person';
  END IF;
END $$;
DROP INDEX IF EXISTS leadership_appointments_assistant_person_idx;
ALTER TABLE leadership_appointments
  DROP COLUMN IF EXISTS assistant_person;
