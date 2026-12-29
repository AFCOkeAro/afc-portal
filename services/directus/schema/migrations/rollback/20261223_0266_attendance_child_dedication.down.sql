-- Rollback for 0266_attendance_child_dedication.sql (batch 73).
-- The column carries a recorded count, so the rollback refuses while any
-- Sunday sheet has a non-zero child dedication count. Clear/export those
-- values first, then rerun.

DO $$
DECLARE
  v_count integer;
BEGIN
  IF to_regclass('public.attendance_sheets') IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'attendance_sheets'
      AND column_name = 'child_dedication_count'
  ) THEN
    SELECT count(*) INTO v_count
    FROM attendance_sheets
    WHERE child_dedication_count > 0;
    IF v_count > 0 THEN
      RAISE EXCEPTION
        'refusing to roll back child dedication counts: attendance_sheets holds % row(s) with non-zero counts. Export/clear them first.',
        v_count;
    END IF;
  END IF;
END $$;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_child_dedication_count_check;
ALTER TABLE attendance_sheets
  DROP COLUMN IF EXISTS child_dedication_count;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'attendance_sheets'
      AND field = 'child_dedication_count';
  END IF;
END $$;
