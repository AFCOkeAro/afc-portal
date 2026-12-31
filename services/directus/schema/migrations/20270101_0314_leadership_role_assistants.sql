-- 0314: assistant holder for a leadership role (Jan 2027).
--
-- Lets a branch Usher or Treasurer role name an assistant who records weekly
-- attendance or finances when the head is not digitally literate. The head
-- stays the primary holder; the assistant is resolved separately in
-- position-modules.ts with the limited assistant module defaults. Idempotent.
-- Rollback: rollback/20270101_0314_leadership_role_assistants.down.sql

ALTER TABLE leadership_appointments
  ADD COLUMN IF NOT EXISTS assistant_person uuid REFERENCES people(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS leadership_appointments_assistant_person_idx
  ON leadership_appointments (assistant_person)
  WHERE assistant_person IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT (assistant_person),
          INSERT (assistant_person),
          UPDATE (assistant_person)
      ON leadership_appointments TO directus_app;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'leadership_appointments', 'assistant_person'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'leadership_appointments'
      AND f.field = 'assistant_person'
  );
END $$;
