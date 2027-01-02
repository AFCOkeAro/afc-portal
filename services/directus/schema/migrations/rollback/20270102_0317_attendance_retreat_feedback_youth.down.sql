-- Guarded rollback for 0317: refuse while new category rows exist.
DO $$
BEGIN
  IF to_regclass('public.attendance_counts') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM attendance_counts
       WHERE category IN ('intermediate', 'afternoon_adults', 'afternoon_children')
     ) THEN
    RAISE EXCEPTION 'refusing to roll back 0317: retreat/rally category rows exist';
  END IF;
END $$;

ALTER TABLE attendance_sheets DROP COLUMN IF EXISTS feedback_template_id;
ALTER TABLE attendance_sessions
  DROP COLUMN IF EXISTS youth_theme,
  DROP COLUMN IF EXISTS youth_anchor;

DO $$
BEGIN
  IF to_regclass('public.attendance_counts') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE attendance_counts
    DROP CONSTRAINT IF EXISTS attendance_counts_category_check;
  ALTER TABLE attendance_counts
    ADD CONSTRAINT attendance_counts_category_check
    CHECK (
      category = ANY (ARRAY[
        'children', 'teens', 'adults', 'youth', 'teachers', 'avs',
        'secretaries', 'senior_friends', 'spillover', 'visitors',
        'newcomers', 'other', 'prayer_0730', 'prayer_0830',
        'adults_teachers', 'teachers_secretaries'
      ])
      OR category LIKE 'class:%'
      OR category LIKE 'centre:%'
    );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE (collection = 'attendance_sheets' AND field = 'feedback_template_id')
       OR (collection = 'attendance_sessions' AND field IN ('youth_theme', 'youth_anchor'));
  END IF;
END $$;
