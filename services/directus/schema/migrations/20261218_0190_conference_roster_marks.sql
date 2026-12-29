-- 0190: Conference centre roster marks (board Dec 2026).
--
-- Person-level attendance for the conference-centre Conference roster:
-- teachers, ministers, pastors and AVS workers from branches connected to
-- the centre, with absence reasons (travelled, sick, gospel errand,
-- maternity, student, other) instead of only absent. Guests from another
-- centre can be added and are recorded with guest_centre. Discipline is
-- derived from people.status; the route refuses present for disciplined rows.
-- Idempotent.

-- The people lifecycle check still excluded left/unknown/disciplined even
-- though the wider status check lists them (0159 widened only one of the two).
-- Align it so a person can be shown as On discipline and refused check-in.
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_status_lifecycle_check;
ALTER TABLE people ADD CONSTRAINT people_status_lifecycle_check
  CHECK (status IN ('active', 'archived', 'deceased', 'left', 'unknown', 'disciplined'));

CREATE TABLE IF NOT EXISTS conference_roster_marks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sheet        uuid NOT NULL REFERENCES attendance_sheets(id) ON DELETE CASCADE,
  person       uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  branch       uuid REFERENCES branches(id) ON DELETE SET NULL,
  status       text NOT NULL DEFAULT 'absent'
                 CHECK (status IN ('present', 'absent', 'travelled', 'sick',
                                   'gospel_errand', 'maternity', 'student', 'other')),
  note         text,
  guest_centre text,
  recorded_by  uuid,
  recorded_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conference_roster_marks_sheet_person_uidx UNIQUE (sheet, person)
);
CREATE INDEX IF NOT EXISTS conference_roster_marks_sheet_idx
  ON conference_roster_marks (sheet);
CREATE INDEX IF NOT EXISTS conference_roster_marks_person_idx
  ON conference_roster_marks (person);

COMMENT ON TABLE conference_roster_marks IS
  'Person-level Conference centre roster marks (0190), with absence reasons and guest-centre tracking.';

GRANT SELECT ON conference_roster_marks TO directus_app;
GRANT INSERT (sheet, person, branch, status, note, guest_centre, recorded_by, recorded_at)
  ON conference_roster_marks TO directus_app;
GRANT UPDATE (branch, status, note, guest_centre, recorded_by, recorded_at)
  ON conference_roster_marks TO directus_app;
GRANT DELETE ON conference_roster_marks TO directus_app;
REVOKE ALL ON conference_roster_marks FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('conference_roster_marks', 'user-check',
     'Conference centre person-level roster marks (0190).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('conference_roster_marks', 'id'),
      ('conference_roster_marks', 'sheet'),
      ('conference_roster_marks', 'person'),
      ('conference_roster_marks', 'branch'),
      ('conference_roster_marks', 'status'),
      ('conference_roster_marks', 'note'),
      ('conference_roster_marks', 'guest_centre'),
      ('conference_roster_marks', 'recorded_by'),
      ('conference_roster_marks', 'recorded_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
