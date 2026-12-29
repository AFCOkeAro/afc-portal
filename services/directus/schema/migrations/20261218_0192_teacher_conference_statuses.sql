-- 0192: Teacher's Conference attendance status reasons (Dec 2026).
-- Adds explicit status (present/absent/travelled/sick/gospel_errand/
-- maternity/student/other) alongside the legacy present boolean; existing
-- rows backfill from present. Idempotent.

ALTER TABLE teacher_conference_attendance
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'present';
UPDATE teacher_conference_attendance
  SET status = CASE WHEN present THEN 'present' ELSE 'absent' END
  WHERE status = 'present' AND present = false;
ALTER TABLE teacher_conference_attendance DROP CONSTRAINT IF EXISTS teacher_conference_attendance_status_check;
ALTER TABLE teacher_conference_attendance
  ADD CONSTRAINT teacher_conference_attendance_status_check
  CHECK (status IN ('present', 'absent', 'travelled', 'sick', 'gospel_errand',
                    'maternity', 'student', 'other'));
GRANT SELECT (status), INSERT (status) ON teacher_conference_attendance TO directus_app;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN RETURN; END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'teacher_conference_attendance', 'status'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'teacher_conference_attendance' AND field = 'status'
  );
END $$;
