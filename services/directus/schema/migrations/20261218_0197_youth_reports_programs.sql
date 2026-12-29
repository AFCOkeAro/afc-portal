-- 0197: Youth monthly branch reports, special programs and youth usher role (Dec 2026).
-- Replicates the Lagos North monthly report form in a compact structured table
-- and adds special programme submissions (branch/zone/area initiatives).

ALTER TABLE youth_officers DROP CONSTRAINT IF EXISTS youth_officers_role_check;
ALTER TABLE youth_officers
  ADD CONSTRAINT youth_officers_role_check
  CHECK (role IN ('youth_head', 'youth_leader', 'secretary',
                  'care_empowerment', 'outreach', 'youth_usher'));

CREATE TABLE IF NOT EXISTS youth_monthly_reports (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch                    uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  zone                      uuid REFERENCES zones(id) ON DELETE SET NULL,
  report_month              date NOT NULL,
  reporter_name             text,
  reporter_phone            text,
  youth_service_held        boolean NOT NULL DEFAULT false,
  youth_services_count      integer NOT NULL DEFAULT 0 CHECK (youth_services_count >= 0),
  youth_attendance_total    integer NOT NULL DEFAULT 0 CHECK (youth_attendance_total >= 0),
  prayer_meeting_held       boolean NOT NULL DEFAULT false,
  prayer_meetings_count     integer NOT NULL DEFAULT 0 CHECK (prayer_meetings_count >= 0),
  prayer_attendance_total   integer NOT NULL DEFAULT 0 CHECK (prayer_attendance_total >= 0),
  outreach_held             boolean NOT NULL DEFAULT false,
  outreach_count            integer NOT NULL DEFAULT 0 CHECK (outreach_count >= 0),
  outreach_types            text,
  souls_won                 integer NOT NULL DEFAULT 0 CHECK (souls_won >= 0),
  follow_ups                integer NOT NULL DEFAULT 0 CHECK (follow_ups >= 0),
  campuses_covered          text,
  campus_fellowships_count  integer NOT NULL DEFAULT 0 CHECK (campus_fellowships_count >= 0),
  campus_student_attendance integer NOT NULL DEFAULT 0 CHECK (campus_student_attendance >= 0),
  major_activities          text,
  revivals_count            integer NOT NULL DEFAULT 0 CHECK (revivals_count >= 0),
  special_programs          text,
  youth_initiatives         text,
  challenges                text,
  achievements              text,
  next_month_plans          text,
  status                    text NOT NULL DEFAULT 'submitted'
                              CHECK (status IN ('draft', 'submitted', 'reviewed')),
  submitted_by              uuid,
  submitted_at              timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT youth_monthly_reports_branch_month_uidx UNIQUE (branch, report_month)
);
CREATE INDEX IF NOT EXISTS youth_monthly_reports_month_idx
  ON youth_monthly_reports (report_month);
CREATE INDEX IF NOT EXISTS youth_monthly_reports_branch_idx
  ON youth_monthly_reports (branch);
CREATE INDEX IF NOT EXISTS youth_monthly_reports_status_idx
  ON youth_monthly_reports (status);

CREATE TABLE IF NOT EXISTS youth_special_programs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title            text NOT NULL,
  program_type     text NOT NULL DEFAULT 'other'
                     CHECK (program_type IN
                       ('youth_concert', 'youth_day', 'revival', 'outreach',
                        'camp', 'conference', 'sports', 'other')),
  scope_level      text NOT NULL DEFAULT 'branch'
                     CHECK (scope_level IN ('branch', 'zone', 'area')),
  branch           uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone             uuid REFERENCES zones(id) ON DELETE SET NULL,
  area             uuid REFERENCES areas(id) ON DELETE SET NULL,
  start_date       date NOT NULL,
  end_date         date,
  venue            text,
  description      text,
  attendance_count integer NOT NULL DEFAULT 0 CHECK (attendance_count >= 0),
  male_count       integer NOT NULL DEFAULT 0 CHECK (male_count >= 0),
  female_count     integer NOT NULL DEFAULT 0 CHECK (female_count >= 0),
  souls_won        integer NOT NULL DEFAULT 0 CHECK (souls_won >= 0),
  follow_ups       integer NOT NULL DEFAULT 0 CHECK (follow_ups >= 0),
  blessings        text,
  challenges       text,
  status           text NOT NULL DEFAULT 'completed'
                     CHECK (status IN ('planned', 'completed', 'cancelled')),
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_special_programs_date_idx
  ON youth_special_programs (start_date);
CREATE INDEX IF NOT EXISTS youth_special_programs_branch_idx
  ON youth_special_programs (branch);
CREATE INDEX IF NOT EXISTS youth_special_programs_zone_idx
  ON youth_special_programs (zone);
CREATE INDEX IF NOT EXISTS youth_special_programs_area_idx
  ON youth_special_programs (area);

COMMENT ON TABLE youth_monthly_reports IS
  'Monthly youth branch reports (0197): services, prayer, outreach, campus, programs and reflections.';
COMMENT ON TABLE youth_special_programs IS
  'Branch/zone/area special youth programmes (0197) with attendance and blessings.';

GRANT SELECT, INSERT, UPDATE, DELETE ON youth_monthly_reports, youth_special_programs TO directus_app;
REVOKE ALL ON youth_monthly_reports, youth_special_programs FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('youth_monthly_reports', 'clipboard-list',
     'Monthly youth branch reports (0197).', false, false, 'all'),
    ('youth_special_programs', 'party-popper',
     'Branch/zone/area special youth programmes (0197).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_monthly_reports','id'), ('youth_monthly_reports','branch'),
      ('youth_monthly_reports','zone'), ('youth_monthly_reports','report_month'),
      ('youth_monthly_reports','reporter_name'), ('youth_monthly_reports','reporter_phone'),
      ('youth_monthly_reports','youth_service_held'), ('youth_monthly_reports','youth_services_count'),
      ('youth_monthly_reports','youth_attendance_total'), ('youth_monthly_reports','prayer_meeting_held'),
      ('youth_monthly_reports','prayer_meetings_count'), ('youth_monthly_reports','prayer_attendance_total'),
      ('youth_monthly_reports','outreach_held'), ('youth_monthly_reports','outreach_count'),
      ('youth_monthly_reports','outreach_types'), ('youth_monthly_reports','souls_won'),
      ('youth_monthly_reports','follow_ups'), ('youth_monthly_reports','campuses_covered'),
      ('youth_monthly_reports','campus_fellowships_count'), ('youth_monthly_reports','campus_student_attendance'),
      ('youth_monthly_reports','major_activities'), ('youth_monthly_reports','revivals_count'),
      ('youth_monthly_reports','special_programs'), ('youth_monthly_reports','youth_initiatives'),
      ('youth_monthly_reports','challenges'), ('youth_monthly_reports','achievements'),
      ('youth_monthly_reports','next_month_plans'), ('youth_monthly_reports','status'),
      ('youth_monthly_reports','submitted_by'), ('youth_monthly_reports','submitted_at'),
      ('youth_monthly_reports','created_at'), ('youth_monthly_reports','updated_at'),
      ('youth_special_programs','id'), ('youth_special_programs','title'),
      ('youth_special_programs','program_type'), ('youth_special_programs','scope_level'),
      ('youth_special_programs','branch'), ('youth_special_programs','zone'),
      ('youth_special_programs','area'), ('youth_special_programs','start_date'),
      ('youth_special_programs','end_date'), ('youth_special_programs','venue'),
      ('youth_special_programs','description'), ('youth_special_programs','attendance_count'),
      ('youth_special_programs','male_count'), ('youth_special_programs','female_count'),
      ('youth_special_programs','souls_won'), ('youth_special_programs','follow_ups'),
      ('youth_special_programs','blessings'), ('youth_special_programs','challenges'),
      ('youth_special_programs','status'), ('youth_special_programs','created_by'),
      ('youth_special_programs','created_at'), ('youth_special_programs','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
