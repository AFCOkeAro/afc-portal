-- 0185: Sunday School enhancements (Dec 2026).
--
-- Registers gain teacher_assistant_person (Teacher/Assistant attendance
-- table). New teacher_conferences + teacher_conference_attendance tables
-- support the weekly branch Teacher's Conference (usually Saturday,
-- occasionally Friday) marking teachers and ministers present. Idempotent.

ALTER TABLE sunday_school_registers
  ADD COLUMN IF NOT EXISTS teacher_assistant_person uuid;
GRANT SELECT (teacher_assistant_person), INSERT (teacher_assistant_person),
      UPDATE (teacher_assistant_person)
  ON sunday_school_registers TO directus_app;

CREATE TABLE IF NOT EXISTS teacher_conferences (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch          uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  zone            uuid REFERENCES zones(id) ON DELETE SET NULL,
  conference_date date NOT NULL,
  title           text,
  notes           text,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS teacher_conferences_branch_date_uidx
  ON teacher_conferences (branch, conference_date);
CREATE INDEX IF NOT EXISTS teacher_conferences_date_idx
  ON teacher_conferences (conference_date);

CREATE TABLE IF NOT EXISTS teacher_conference_attendance (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conference  uuid NOT NULL REFERENCES teacher_conferences(id) ON DELETE CASCADE,
  branch      uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone        uuid REFERENCES zones(id) ON DELETE SET NULL,
  person      uuid NOT NULL,
  present     boolean NOT NULL DEFAULT true,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT teacher_conference_attendance_pair_uidx UNIQUE (conference, person)
);
CREATE INDEX IF NOT EXISTS teacher_conference_attendance_conf_idx
  ON teacher_conference_attendance (conference);

COMMENT ON TABLE teacher_conferences IS
  'Weekly branch Teacher''s Conference (0185) with date/branch idempotency.';
COMMENT ON TABLE teacher_conference_attendance IS
  'Present marks for the teachers and ministers at a Teacher''s Conference (0185).';

GRANT SELECT ON teacher_conferences TO directus_app;
GRANT INSERT (branch, zone, conference_date, title, notes, created_by, created_at, updated_at)
  ON teacher_conferences TO directus_app;
GRANT UPDATE (title, notes, updated_at) ON teacher_conferences TO directus_app;
GRANT SELECT ON teacher_conference_attendance TO directus_app;
GRANT INSERT (conference, branch, zone, person, present, recorded_at)
  ON teacher_conference_attendance TO directus_app;
GRANT DELETE ON teacher_conference_attendance TO directus_app;
REVOKE ALL ON teacher_conferences FROM PUBLIC;
REVOKE ALL ON teacher_conference_attendance FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('teacher_conferences', 'users',
     'Weekly Teacher''s Conferences by branch (0185).', false, false, 'all'),
    ('teacher_conference_attendance', 'user-check',
     'Teacher''s Conference attendance marks (0185).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('sunday_school_registers', 'teacher_assistant_person'),
      ('teacher_conferences', 'id'), ('teacher_conferences', 'branch'),
      ('teacher_conferences', 'zone'), ('teacher_conferences', 'conference_date'),
      ('teacher_conferences', 'title'), ('teacher_conferences', 'notes'),
      ('teacher_conferences', 'created_by'), ('teacher_conferences', 'created_at'),
      ('teacher_conferences', 'updated_at'),
      ('teacher_conference_attendance', 'id'),
      ('teacher_conference_attendance', 'conference'),
      ('teacher_conference_attendance', 'branch'),
      ('teacher_conference_attendance', 'zone'),
      ('teacher_conference_attendance', 'person'),
      ('teacher_conference_attendance', 'present'),
      ('teacher_conference_attendance', 'recorded_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
