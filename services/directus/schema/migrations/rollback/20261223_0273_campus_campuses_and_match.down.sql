-- Rollback for 0273_campus_campuses_and_student_profile.sql (batch 78).
-- Refuses while campus match reports or matched students exist so leader
-- matching work is not silently lost.

DO $$
DECLARE
  v_reports integer := 0;
  v_students integer := 0;
BEGIN
  IF to_regclass('public.campus_match_reports') IS NOT NULL THEN
    SELECT count(*) INTO v_reports FROM campus_match_reports;
    IF v_reports > 0 THEN
      RAISE EXCEPTION
        'refusing to roll back campus matching: % institution match/call report row(s) exist. Export them first.',
        v_reports;
    END IF;
  END IF;
  IF to_regclass('public.campus_students') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'campus_students'
         AND column_name = 'campus_match_status'
     ) THEN
    SELECT count(*) INTO v_students FROM campus_students
    WHERE campus IS NOT NULL OR campus_match_status <> 'unmatched';
    IF v_students > 0 THEN
      RAISE EXCEPTION
        'refusing to roll back campus matching: % campus student row(s) carry campus/match data. Clear/export them first.',
        v_students;
    END IF;
  END IF;
END $$;

DROP TABLE IF EXISTS campus_match_reports;
DROP TABLE IF EXISTS campus_campuses;

ALTER TABLE campus_students
  DROP CONSTRAINT IF EXISTS campus_students_campus_match_status_check;
ALTER TABLE campus_students
  DROP COLUMN IF EXISTS campus_match_note;
ALTER TABLE campus_students
  DROP COLUMN IF EXISTS campus_match_status;
ALTER TABLE campus_students
  DROP COLUMN IF EXISTS campus;

DELETE FROM campus_institutions
WHERE id NOT IN ('c0a00001-0001-4001-8001-000000000001', 'c0a00001-0001-4001-8001-000000000002');

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection IN ('campus_campuses', 'campus_match_reports');
    DELETE FROM directus_fields
    WHERE collection = 'campus_students'
      AND field IN ('campus', 'campus_match_status', 'campus_match_note');
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections
    WHERE collection IN ('campus_campuses', 'campus_match_reports');
  END IF;
END $$;
