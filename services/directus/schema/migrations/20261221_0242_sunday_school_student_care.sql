-- 0242: Sunday School student care — notes + temporary-away category.
--
-- The board asked for a free-form note on enrolled class students and a way
-- to mark a student temporarily away (currently in school, travelling, sick
-- or other) so the class can list them in categories and their absence is
-- treated as temporary away rather than an ordinary absence. Idempotent.

ALTER TABLE sunday_school_enrolments
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS away_status text,
  ADD COLUMN IF NOT EXISTS away_note text;

ALTER TABLE sunday_school_enrolments
  DROP CONSTRAINT IF EXISTS sunday_school_enrolments_away_status_check;
ALTER TABLE sunday_school_enrolments
  ADD CONSTRAINT sunday_school_enrolments_away_status_check
  CHECK (away_status IS NULL OR away_status IN ('in_school', 'travelling', 'sick', 'other'));

COMMENT ON COLUMN sunday_school_enrolments.notes IS
  'Free-form teacher note about this enrolled student.';
COMMENT ON COLUMN sunday_school_enrolments.away_status IS
  'Temporary-away category: in_school, travelling, sick or other (null = active).';
COMMENT ON COLUMN sunday_school_enrolments.away_note IS
  'Optional detail for the temporary-away status.';

GRANT UPDATE (notes, away_status, away_note)
  ON sunday_school_enrolments TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('sunday_school_enrolments', 'notes'),
    ('sunday_school_enrolments', 'away_status'),
    ('sunday_school_enrolments', 'away_note')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = v.collection AND f.field = v.field
  );
END $$;
