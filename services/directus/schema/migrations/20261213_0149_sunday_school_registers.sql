-- 0149: Sunday School classes by branch + weekly class registers.
--
-- Board Dec 2026 (Oke Aro model): branches create their own classes
-- (Elementary by age band + a Yoruba all-ages class; Junior 13-17 by
-- language and gender; Senior 18+ by language, mixed), enrolment is
-- strictly by age, teachers are mapped per Sunday (no permanent class
-- teacher), and class attendance is marked per Sunday.
--
-- sunday_school_classes gains the placement fields the app already
-- pretended existed (level/language were type-only conventions):
--   level      elementary | junior | senior
--   age_min/age_max  inclusive age band (null = unbounded on that side)
--   language   english | yoruba | igbo | sign_language | other
--   gender     all | male | female (who the class is for)
--   area       area-wide classes (branch null), parity with departments
-- The legacy standing `teacher` column stays (nullable, unused by the
-- weekly flow).
--
-- sunday_school_registers: one row per (class, Sunday) with the teacher
-- of the day. sunday_school_attendance: present rows per register.
-- branch/zone are denormalised onto both so Directus row policies can
-- scope them like every other register. Idempotent throughout.

ALTER TABLE sunday_school_classes
  ADD COLUMN IF NOT EXISTS level text CHECK (level IN ('elementary', 'junior', 'senior')),
  ADD COLUMN IF NOT EXISTS age_min integer CHECK (age_min IS NULL OR age_min >= 0),
  ADD COLUMN IF NOT EXISTS age_max integer CHECK (age_max IS NULL OR age_max >= 0),
  ADD COLUMN IF NOT EXISTS language text CHECK (language IN ('english', 'yoruba', 'igbo', 'sign_language', 'other')),
  ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT 'all' CHECK (gender IN ('all', 'male', 'female')),
  ADD COLUMN IF NOT EXISTS area uuid REFERENCES areas(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sunday_school_classes_age_band_check'
  ) THEN
    ALTER TABLE sunday_school_classes
      ADD CONSTRAINT sunday_school_classes_age_band_check
      CHECK (age_min IS NULL OR age_max IS NULL OR age_max >= age_min);
  END IF;
END $$;

COMMENT ON COLUMN sunday_school_classes.level IS
  'Section: elementary (2-12), junior (13-17) or senior (18+). Nullable on legacy rows.';
COMMENT ON COLUMN sunday_school_classes.age_min IS
  'Inclusive youngest age for strict age enrolment; null = no lower bound.';
COMMENT ON COLUMN sunday_school_classes.age_max IS
  'Inclusive oldest age for strict age enrolment; null = no upper bound.';
COMMENT ON COLUMN sunday_school_classes.language IS
  'Teaching language of the class: english, yoruba, igbo, sign_language or other.';
COMMENT ON COLUMN sunday_school_classes.gender IS
  'Who the class is for: all, male or female (Junior classes at Oke Aro are gender-split).';

CREATE TABLE IF NOT EXISTS sunday_school_registers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class          uuid NOT NULL REFERENCES sunday_school_classes(id) ON DELETE CASCADE,
  branch         uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone           uuid REFERENCES zones(id) ON DELETE SET NULL,
  service_date   date NOT NULL,
  teacher_person uuid REFERENCES people(id) ON DELETE SET NULL,
  notes          text,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class, service_date)
);
COMMENT ON TABLE sunday_school_registers IS
  'One Sunday School register per class per Sunday, with the teacher of the day (no permanent class teacher).';

CREATE TABLE IF NOT EXISTS sunday_school_attendance (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  register    uuid NOT NULL REFERENCES sunday_school_registers(id) ON DELETE CASCADE,
  person      uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  branch      uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone        uuid REFERENCES zones(id) ON DELETE SET NULL,
  present     boolean NOT NULL DEFAULT true,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (register, person)
);
COMMENT ON TABLE sunday_school_attendance IS
  'Present/absent marks for one Sunday School register. Only present rows are stored by the portal routes.';

GRANT SELECT (level, age_min, age_max, language, gender, area),
       INSERT (level, age_min, age_max, language, gender, area),
       UPDATE (level, age_min, age_max, language, gender, area)
  ON sunday_school_classes TO directus_app;

GRANT SELECT ON sunday_school_registers TO directus_app;
GRANT INSERT (class, branch, zone, service_date, teacher_person, notes, created_by),
       UPDATE (teacher_person, notes, branch, zone, updated_at)
  ON sunday_school_registers TO directus_app;

GRANT SELECT ON sunday_school_attendance TO directus_app;
GRANT INSERT (register, person, branch, zone, present),
       UPDATE (present, branch, zone)
  ON sunday_school_attendance TO directus_app;
GRANT DELETE ON sunday_school_attendance TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
VALUES
  ('sunday_school_registers', 'clipboard-list',
   'One Sunday School register per class per Sunday, with the teacher of the day.', false, false, 'all'),
  ('sunday_school_attendance', 'user-check',
   'Present marks for a Sunday School register.', false, false, 'all')
ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
VALUES
      ('sunday_school_classes', 'level'), ('sunday_school_classes', 'age_min'),
      ('sunday_school_classes', 'age_max'), ('sunday_school_classes', 'language'),
      ('sunday_school_classes', 'gender'), ('sunday_school_classes', 'area'),
      ('sunday_school_registers', 'id'), ('sunday_school_registers', 'class'),
      ('sunday_school_registers', 'branch'), ('sunday_school_registers', 'zone'),
      ('sunday_school_registers', 'service_date'), ('sunday_school_registers', 'teacher_person'),
      ('sunday_school_registers', 'notes'), ('sunday_school_registers', 'created_by'),
      ('sunday_school_registers', 'created_at'), ('sunday_school_registers', 'updated_at'),
      ('sunday_school_attendance', 'id'), ('sunday_school_attendance', 'register'),
      ('sunday_school_attendance', 'person'), ('sunday_school_attendance', 'branch'),
      ('sunday_school_attendance', 'zone'), ('sunday_school_attendance', 'present'),
      ('sunday_school_attendance', 'recorded_at')
ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- Policy rows mirroring the matrix: area all-rows; zone/branch scoped by
-- the denormalised placement columns; department leaders and volunteers
-- may run registers in their branch (they are the Sunday teachers).
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, coll.collection, act.action,
    CASE
      WHEN pol.name = 'Zone Admin Policy' THEN
        '{"_or": [{"zone": {"_eq": "$CURRENT_USER.zone"}}, {"zone": {"_in": "$CURRENT_USER.zone_ids"}}]}'::jsonb
      WHEN pol.name IN ('Branch Admin Policy', 'Department Leader Policy', 'Volunteer Policy') THEN
        '{"branch": {"_in": "$CURRENT_USER.branch_ids"}}'::jsonb
      ELSE NULL
    END,
    NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('sunday_school_registers'), ('sunday_school_attendance')) AS coll(collection)
  CROSS JOIN (VALUES ('read'), ('create'), ('update')) AS act(action)
  WHERE pol.name IN (
    'Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy',
    'Department Leader Policy', 'Volunteer Policy'
  )
  ON CONFLICT DO NOTHING;
END $$;
