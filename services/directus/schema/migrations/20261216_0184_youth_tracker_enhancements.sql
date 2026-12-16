-- 0184: youth tracker enhancements (Dec 2026).
--
-- youth_profiles.candidate_status: No Admission / Awaiting / Deferred /
-- Undergraduate.
-- exam_results: exam_body (WAEC/NECO/GCE/NABTEB/JAMB/other), candidate_number;
-- unique indexes widened with exam_body so a candidate can hold more than one
-- O'Level diet in the same year. Existing WAEC/UTME rows backfill to
-- waec/jamb. Institution/course already exist.
-- undergraduate_contact_logs: YDD branch official call/chat records with
-- spirituality, welfare and academics fields. Idempotent.

ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS candidate_status text
    CHECK (candidate_status IS NULL OR candidate_status IN
      ('no_admission', 'awaiting', 'deferred', 'undergraduate'));
GRANT SELECT (candidate_status), INSERT (candidate_status), UPDATE (candidate_status)
  ON youth_profiles TO directus_app;

ALTER TABLE exam_results ADD COLUMN IF NOT EXISTS exam_body text;
ALTER TABLE exam_results ADD COLUMN IF NOT EXISTS candidate_number text;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'exam_results_exam_body_check'
  ) THEN
    ALTER TABLE exam_results
      ADD CONSTRAINT exam_results_exam_body_check
      CHECK (exam_body IS NULL OR exam_body IN
        ('waec', 'neco', 'gce', 'nabteb', 'jamb', 'other'));
  END IF;
END $$;
UPDATE exam_results SET exam_body = 'waec' WHERE exam = 'waec' AND exam_body IS NULL;
UPDATE exam_results SET exam_body = 'jamb' WHERE exam = 'utme' AND exam_body IS NULL;
DROP INDEX IF EXISTS exam_results_cstudent_uidx;
DROP INDEX IF EXISTS exam_results_person_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS exam_results_cstudent_uidx
  ON exam_results (campus_student, exam, exam_year, COALESCE(exam_body, ''))
  WHERE campus_student IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS exam_results_person_uidx
  ON exam_results (person, exam, exam_year, COALESCE(exam_body, ''))
  WHERE person IS NOT NULL;
GRANT SELECT (exam_body, candidate_number),
      INSERT (exam_body, candidate_number),
      UPDATE (exam_body, candidate_number)
  ON exam_results TO directus_app;

CREATE TABLE IF NOT EXISTS undergraduate_contact_logs (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campus_student       uuid NOT NULL,
  contact_date         date NOT NULL DEFAULT CURRENT_DATE,
  contact_mode         text NOT NULL DEFAULT 'call'
                         CHECK (contact_mode IN ('call', 'chat', 'visit', 'other')),
  officer_name         text,
  created_by           uuid,
  fellowship_attending boolean NOT NULL DEFAULT false,
  church_attending     boolean NOT NULL DEFAULT false,
  spirituality_notes   text,
  welfare_food         boolean NOT NULL DEFAULT false,
  welfare_health       boolean NOT NULL DEFAULT false,
  welfare_finance      boolean NOT NULL DEFAULT false,
  welfare_notes        text,
  current_gp           numeric(4,2) CHECK (current_gp IS NULL OR current_gp >= 0),
  cgpa                 numeric(4,2) CHECK (cgpa IS NULL OR cgpa >= 0),
  academics_notes      text,
  created_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS undergraduate_contact_logs_student_idx
  ON undergraduate_contact_logs (campus_student, contact_date);
CREATE INDEX IF NOT EXISTS undergraduate_contact_logs_created_idx
  ON undergraduate_contact_logs (created_at);

COMMENT ON TABLE undergraduate_contact_logs IS
  'YDD branch official outreach records for undergraduates (0184): call/chat mode, spirituality (fellowship/church), welfare (food/health/finance), academics (current GP/CGPA) and notes.';

GRANT SELECT ON undergraduate_contact_logs TO directus_app;
GRANT INSERT (campus_student, contact_date, contact_mode, officer_name, created_by,
              fellowship_attending, church_attending, spirituality_notes,
              welfare_food, welfare_health, welfare_finance, welfare_notes,
              current_gp, cgpa, academics_notes, created_at)
  ON undergraduate_contact_logs TO directus_app;
GRANT UPDATE (contact_mode, officer_name, fellowship_attending, church_attending,
              spirituality_notes, welfare_food, welfare_health, welfare_finance,
              welfare_notes, current_gp, cgpa, academics_notes)
  ON undergraduate_contact_logs TO directus_app;
REVOKE ALL ON undergraduate_contact_logs FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('undergraduate_contact_logs', 'phone',
    'YDD official call/chat records for undergraduates (0184).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_profiles', 'candidate_status'),
      ('exam_results', 'exam_body'), ('exam_results', 'candidate_number'),
      ('undergraduate_contact_logs', 'id'),
      ('undergraduate_contact_logs', 'campus_student'),
      ('undergraduate_contact_logs', 'contact_date'),
      ('undergraduate_contact_logs', 'contact_mode'),
      ('undergraduate_contact_logs', 'officer_name'),
      ('undergraduate_contact_logs', 'created_by'),
      ('undergraduate_contact_logs', 'fellowship_attending'),
      ('undergraduate_contact_logs', 'church_attending'),
      ('undergraduate_contact_logs', 'spirituality_notes'),
      ('undergraduate_contact_logs', 'welfare_food'),
      ('undergraduate_contact_logs', 'welfare_health'),
      ('undergraduate_contact_logs', 'welfare_finance'),
      ('undergraduate_contact_logs', 'welfare_notes'),
      ('undergraduate_contact_logs', 'current_gp'),
      ('undergraduate_contact_logs', 'cgpa'),
      ('undergraduate_contact_logs', 'academics_notes'),
      ('undergraduate_contact_logs', 'created_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
