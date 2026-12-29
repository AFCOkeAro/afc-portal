-- 0291: attendance/outreach redesign (Dec 2026 batch 120).
--
-- Weekly attendance additions:
--   * Retreat/Rally special programme keys (Easter Retreat, December Retreat,
--     October Rally) and their cost breakdown / total cost on attendance_sheets.
--   * young_people_service flag on attendance_sessions (Evening Revival can be
--     marked as a Young People Service).
--   * afternoon_sunday_school session type (not held by default on the Sunday
--     sheet).
--   * approval workflow for late sheets without attendance/blessings after a
--     week: approval_status (approved|pending), note, approver and timestamp;
--     blessings_updated_at records previous-edit blessing updates.
--   * attendance_counts category check accepts teachers_secretaries for the
--     Retreat/Rally breakdown (Teachers/Secretaries, Adult, Youth, Teens,
--     Children, Visitors).
--
-- Outreach & AVS:
--   * outreach_weekly_reports: one secretary report per school per week with
--     challenges, victories and the visited-but-nothing-to-report marker.
--
-- Idempotent throughout. Rollback: rollback/20261229_0291_attendance_outreach_redesign.down.sql

ALTER TABLE attendance_sheets
  ADD COLUMN IF NOT EXISTS cost_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS total_cost numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approval_note text,
  ADD COLUMN IF NOT EXISTS approved_by uuid,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS blessings_updated_at timestamptz;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_cost_breakdown_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_cost_breakdown_check
  CHECK (jsonb_typeof(cost_breakdown) = 'object');

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_total_cost_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_total_cost_check CHECK (total_cost >= 0);

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_approval_status_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_approval_status_check
  CHECK (approval_status IN ('approved', 'pending'));

COMMENT ON COLUMN attendance_sheets.cost_breakdown IS
  'Retreats/Rally financial cost breakdown JSON object (0291): transport, accommodation, feeding, venue, materials, honorarium, other.';
COMMENT ON COLUMN attendance_sheets.total_cost IS
  'Total cost of a special programme, from submitted cost breakdown or added later (0291).';
COMMENT ON COLUMN attendance_sheets.approval_status IS
  'Late-sheet approval state (0291): pending when a week-old sheet lacks attendance/blessings; approved by an admin.';
COMMENT ON COLUMN attendance_sheets.blessings_updated_at IS
  'When blessings were last added/edited from a previous-edit form (0291).';

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS young_people_service boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN attendance_sessions.young_people_service IS
  'Evening Revival marked as a Young People Service (0291).';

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
        'newcomers', 'other',
        'prayer_0730', 'prayer_0830', 'adults_teachers',
        'teachers_secretaries'
      ])
      OR category LIKE 'class:%'
      OR category LIKE 'centre:%'
    );
END $$;

DO $$
BEGIN
  IF to_regclass('public.attendance_sessions') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE attendance_sessions
    DROP CONSTRAINT IF EXISTS attendance_sessions_session_type_check;
  ALTER TABLE attendance_sessions
    ADD CONSTRAINT attendance_sessions_session_type_check
    CHECK (session_type = ANY (ARRAY[
      'sunday_school', 'elementary', 'devotional', 'youth_service',
      'revival_service', 'sunday_service', 'midweek', 'event', 'camp',
      'department', 'special', 'breakout', 'panel', 'talk', 'q_and_a',
      'workshop', 'worship', 'other', 'article_review', 'interactive',
      'prayer_session', 'keynote', 'movie',
      'prayer_room', 'bible_study', 'conference_centre', 'meal',
      'afternoon_sunday_school'
    ]));
END $$;

ALTER TABLE attendance_sheets
  DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
    special_program IS NULL OR special_program IN (
      'wedding',
      'concert',
      'youth_program',
      'christmas_service',
      'christmas_program',
      'childrens_program',
      'watch_night',
      'new_year_service',
      'funeral',
      'retreat',
      'rally',
      'easter_retreat',
      'december_retreat',
      'october_rally',
      'other'
    )
  );

CREATE TABLE IF NOT EXISTS outreach_weekly_reports (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location            uuid NOT NULL,
  branch              uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone                uuid REFERENCES zones(id) ON DELETE SET NULL,
  secretary_person    uuid REFERENCES people(id) ON DELETE SET NULL,
  week_start          date NOT NULL,
  visited             boolean NOT NULL DEFAULT true,
  nothing_to_report   boolean NOT NULL DEFAULT false,
  challenges          text,
  victories           text,
  notes               text,
  submitted_by        uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE outreach_weekly_reports
  DROP CONSTRAINT IF EXISTS outreach_weekly_reports_report_content_check;
ALTER TABLE outreach_weekly_reports
  ADD CONSTRAINT outreach_weekly_reports_report_content_check CHECK (
    nothing_to_report
    OR NOT visited
    OR coalesce(btrim(challenges), '') <> ''
    OR coalesce(btrim(victories), '') <> ''
    OR coalesce(btrim(notes), '') <> ''
  );

CREATE UNIQUE INDEX IF NOT EXISTS outreach_weekly_reports_location_week_person_unique
  ON outreach_weekly_reports (
    location,
    week_start,
    coalesce(secretary_person, '00000000-0000-0000-0000-000000000000'::uuid)
  );
CREATE INDEX IF NOT EXISTS outreach_weekly_reports_branch_week_idx
  ON outreach_weekly_reports (branch, week_start);
CREATE INDEX IF NOT EXISTS outreach_weekly_reports_location_idx
  ON outreach_weekly_reports (location);

COMMENT ON TABLE outreach_weekly_reports IS
  'AFC-1476 batch 120 (0291): secretary weekly visitation report per outreach school/location with challenges, victories and visited-but-nothing-to-report option.';
COMMENT ON COLUMN outreach_weekly_reports.week_start IS
  'Monday of the reported school week (normalized server-side).';
COMMENT ON COLUMN outreach_weekly_reports.nothing_to_report IS
  'Secretary visited the school but has nothing to report; content fields may stay empty.';

GRANT SELECT (cost_breakdown, total_cost, approval_status, approval_note,
              approved_by, approved_at, blessings_updated_at),
      INSERT (cost_breakdown, total_cost, approval_status, approval_note,
              approved_by, approved_at, blessings_updated_at),
      UPDATE (cost_breakdown, total_cost, approval_status, approval_note,
              approved_by, approved_at, blessings_updated_at)
  ON attendance_sheets TO directus_app;

GRANT SELECT (young_people_service), INSERT (young_people_service),
      UPDATE (young_people_service)
  ON attendance_sessions TO directus_app;

GRANT SELECT ON outreach_weekly_reports TO directus_app;
GRANT INSERT (location, branch, zone, secretary_person, week_start, visited,
              nothing_to_report, challenges, victories, notes, submitted_by),
      UPDATE (location, branch, zone, secretary_person, week_start, visited,
              nothing_to_report, challenges, victories, notes, updated_at)
  ON outreach_weekly_reports TO directus_app;
GRANT DELETE ON outreach_weekly_reports TO directus_app;
REVOKE ALL ON outreach_weekly_reports FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('outreach_weekly_reports', 'clipboard-check',
     'Secretary weekly outreach visitation reports (challenges, victories, visited-no-report).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  VALUES
    ('attendance_sheets', 'cost_breakdown'),
    ('attendance_sheets', 'total_cost'),
    ('attendance_sheets', 'approval_status'),
    ('attendance_sheets', 'approval_note'),
    ('attendance_sheets', 'approved_by'),
    ('attendance_sheets', 'approved_at'),
    ('attendance_sheets', 'blessings_updated_at'),
    ('attendance_sessions', 'young_people_service'),
    ('outreach_weekly_reports', 'id'),
    ('outreach_weekly_reports', 'location'),
    ('outreach_weekly_reports', 'branch'),
    ('outreach_weekly_reports', 'zone'),
    ('outreach_weekly_reports', 'secretary_person'),
    ('outreach_weekly_reports', 'week_start'),
    ('outreach_weekly_reports', 'visited'),
    ('outreach_weekly_reports', 'nothing_to_report'),
    ('outreach_weekly_reports', 'challenges'),
    ('outreach_weekly_reports', 'victories'),
    ('outreach_weekly_reports', 'notes'),
    ('outreach_weekly_reports', 'submitted_by'),
    ('outreach_weekly_reports', 'created_at'),
    ('outreach_weekly_reports', 'updated_at')
  ON CONFLICT DO NOTHING;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, 'outreach_weekly_reports', act.action,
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
  WHERE (pol.name IN ('Super Admin Policy', 'Area Admin Policy')
         AND act.action IN ('read', 'create', 'update', 'delete'))
     OR (pol.name = 'Zone Admin Policy'
         AND act.action IN ('read', 'create', 'update', 'delete'))
     OR (pol.name = 'Branch Admin Policy'
         AND act.action IN ('read', 'create', 'update', 'delete'))
     OR (pol.name in ('Department Leader Policy', 'Volunteer Policy')
         AND act.action IN ('read', 'create', 'update'))
  ON CONFLICT DO NOTHING;
END $$;
