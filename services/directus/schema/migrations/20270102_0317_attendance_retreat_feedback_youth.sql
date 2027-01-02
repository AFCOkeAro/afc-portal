-- 0317: Retreat/Rally + special-programme capture refinements (Jan 2027).
--
-- * attendance_counts accepts intermediate and afternoon retreat/rally rows.
-- * attendance_sessions carries youth_theme and youth_anchor for Youth Service.
-- * attendance_sheets links an attached feedback_templates row for Retreat/Rally.
-- Idempotent. Rollback: rollback/20270102_0317_attendance_retreat_feedback_youth.down.sql

ALTER TABLE attendance_sheets
  ADD COLUMN IF NOT EXISTS feedback_template_id uuid
    REFERENCES feedback_templates(id) ON DELETE SET NULL;

COMMENT ON COLUMN attendance_sheets.feedback_template_id IS
  'Feedback form template attached to a Retreat/Rally attendance record (0317).';

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS youth_theme text,
  ADD COLUMN IF NOT EXISTS youth_anchor text;

COMMENT ON COLUMN attendance_sessions.youth_theme IS
  'Youth Service theme/theme title recorded with attendance (0317).';
COMMENT ON COLUMN attendance_sessions.youth_anchor IS
  'Youth Service anchor scripture recorded with attendance (0317).';

GRANT SELECT (feedback_template_id), INSERT (feedback_template_id),
      UPDATE (feedback_template_id)
  ON attendance_sheets TO directus_app;

GRANT SELECT (youth_theme, youth_anchor), INSERT (youth_theme, youth_anchor),
      UPDATE (youth_theme, youth_anchor)
  ON attendance_sessions TO directus_app;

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
        'adults_teachers', 'teachers_secretaries',
        'intermediate', 'afternoon_adults', 'afternoon_children'
      ])
      OR category LIKE 'class:%'
      OR category LIKE 'centre:%'
    );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('attendance_sheets', 'feedback_template_id'),
    ('attendance_sessions', 'youth_theme'),
    ('attendance_sessions', 'youth_anchor')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = v.collection AND df.field = v.field
  );
END $$;
