-- Rollback 0242: drop the Sunday School student-care columns and metadata.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'sunday_school_enrolments'
       AND field IN ('notes', 'away_status', 'away_note');
  END IF;
  IF to_regclass('public.sunday_school_enrolments') IS NOT NULL THEN
    ALTER TABLE sunday_school_enrolments
      DROP CONSTRAINT IF EXISTS sunday_school_enrolments_away_status_check,
      DROP COLUMN IF EXISTS away_note,
      DROP COLUMN IF EXISTS away_status,
      DROP COLUMN IF EXISTS notes;
  END IF;
END $$;
