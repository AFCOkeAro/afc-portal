-- 0152: weekly attendance sheets (Sunday service record per branch).
--
-- Board Dec 2026: one weekly sheet per branch Sunday carrying every
-- service (Sunday School with Teachers + per-class rows, Elementary,
-- Children Devotional, Adults Devotional, Youth, Revival), each service
-- markable held / not held and special (+ note), counts as Adults and
-- Children by male/female (total-only allowed, never hand-entered when a
-- sex split exists), newcomers per service, Prayer Room counts at
-- 07:30/08:30 on the Sunday School session, previous-Wednesday Bible
-- Study + Teachers Conference submission flags, blessings totals, plus
-- Wednesday Bible Study sheets (per centre) and special-program sheets
-- (wedding/funeral/concert). Counts reuse attendance_counts
-- (category x sex); sessions stay the dashboard/report grain.
--
-- branches.attendance_pin_hash lets branch ushers open the weekly sheet
-- with a standing branch PIN instead of a fresh kiosk code every week
-- (scrypt hash, set by branch admins through the portal).
--
-- Idempotent throughout; policy rows mirror the attendance registers.

CREATE TABLE IF NOT EXISTS attendance_sheets (
  id                               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch                           uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  zone                             uuid REFERENCES zones(id) ON DELETE SET NULL,
  kind                             text NOT NULL CHECK (kind IN ('sunday', 'bible_study', 'special')),
  service_date                     date NOT NULL,
  special_program                  text CHECK (special_program IN ('wedding', 'funeral', 'concert', 'other')),
  special_note                     text,
  source                           text NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'pin')),
  submitted_by                     uuid,
  bible_study_submitted            boolean NOT NULL DEFAULT false,
  teachers_conference_submitted    boolean NOT NULL DEFAULT false,
  salvation                        integer,
  sanctification                   integer,
  baptism_holy_ghost               integer,
  healing                          integer,
  reanointing                      integer,
  other_count                      integer,
  notes                            text,
  created_at                       timestamptz NOT NULL DEFAULT now(),
  updated_at                       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE attendance_sheets IS
  'Weekly attendance sheet per branch: Sunday services, Wednesday Bible Study, or a special program. Counts live on attendance_counts via the sheet''s sessions.';

CREATE UNIQUE INDEX IF NOT EXISTS attendance_sheets_sunday_unique
  ON attendance_sheets (branch, service_date) WHERE kind = 'sunday';
CREATE UNIQUE INDEX IF NOT EXISTS attendance_sheets_bible_study_unique
  ON attendance_sheets (branch, service_date) WHERE kind = 'bible_study';

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS sheet_id uuid REFERENCES attendance_sheets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sheet_service_key text,
  ADD COLUMN IF NOT EXISTS held boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_special boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS special_note text;

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS attendance_pin_hash text;

COMMENT ON COLUMN attendance_sessions.sheet_id IS
  'Weekly sheet this session belongs to (0152); null for kiosk/import captures.';
COMMENT ON COLUMN attendance_sessions.held IS
  'false when the service was not held that Sunday (sheet still records the fact).';
COMMENT ON COLUMN branches.attendance_pin_hash IS
  'Scrypt hash of the standing branch attendance PIN for usher weekly-sheet access.';

GRANT SELECT ON attendance_sheets TO directus_app;
GRANT INSERT (branch, zone, kind, service_date, special_program, special_note, source,
              submitted_by, bible_study_submitted, teachers_conference_submitted,
              salvation, sanctification, baptism_holy_ghost, healing, reanointing,
              other_count, notes),
       UPDATE (zone, special_program, special_note, source, submitted_by,
               bible_study_submitted, teachers_conference_submitted,
               salvation, sanctification, baptism_holy_ghost, healing, reanointing,
               other_count, notes, updated_at)
  ON attendance_sheets TO directus_app;

GRANT SELECT (sheet_id, sheet_service_key, held, is_special, special_note),
       INSERT (sheet_id, sheet_service_key, held, is_special, special_note),
       UPDATE (sheet_id, sheet_service_key, held, is_special, special_note)
  ON attendance_sessions TO directus_app;

GRANT SELECT (attendance_pin_hash), INSERT (attendance_pin_hash), UPDATE (attendance_pin_hash)
  ON branches TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
VALUES
  ('attendance_sheets', 'clipboard-list',
   'Weekly attendance sheet per branch (Sunday services, Bible Study, special programs).', false, false, 'all')
ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
VALUES
      ('attendance_sheets', 'id'), ('attendance_sheets', 'branch'),
      ('attendance_sheets', 'zone'), ('attendance_sheets', 'kind'),
      ('attendance_sheets', 'service_date'), ('attendance_sheets', 'special_program'),
      ('attendance_sheets', 'special_note'), ('attendance_sheets', 'source'),
      ('attendance_sheets', 'submitted_by'), ('attendance_sheets', 'bible_study_submitted'),
      ('attendance_sheets', 'teachers_conference_submitted'), ('attendance_sheets', 'salvation'),
      ('attendance_sheets', 'sanctification'), ('attendance_sheets', 'baptism_holy_ghost'),
      ('attendance_sheets', 'healing'), ('attendance_sheets', 'reanointing'),
      ('attendance_sheets', 'other_count'), ('attendance_sheets', 'notes'),
      ('attendance_sheets', 'created_at'), ('attendance_sheets', 'updated_at'),
      ('attendance_sessions', 'sheet_id'), ('attendance_sessions', 'sheet_service_key'),
      ('attendance_sessions', 'held'), ('attendance_sessions', 'is_special'),
      ('attendance_sessions', 'special_note'),
      ('branches', 'attendance_pin_hash')
ON CONFLICT DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, 'attendance_sheets', act.action,
    CASE
      WHEN pol.name = 'Zone Admin Policy' THEN
        '{"_or": [{"zone": {"_eq": "$CURRENT_USER.zone"}}, {"zone": {"_in": "$CURRENT_USER.zone_ids"}}]}'::jsonb
      WHEN pol.name IN ('Branch Admin Policy', 'Department Leader Policy', 'Volunteer Policy') THEN
        '{"branch": {"_in": "$CURRENT_USER.branch_ids"}}'::jsonb
      ELSE NULL
    END,
    NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('read'), ('create'), ('update'), ('delete')) AS act(action)
  WHERE (pol.name IN ('Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy')
         AND act.action IN ('read', 'create', 'update', 'delete'))
     OR (pol.name = 'Department Leader Policy'
         AND act.action IN ('read', 'create', 'update'))
     OR (pol.name = 'Volunteer Policy' AND act.action IN ('read', 'create', 'update'))
  ON CONFLICT DO NOTHING;
END $$;
