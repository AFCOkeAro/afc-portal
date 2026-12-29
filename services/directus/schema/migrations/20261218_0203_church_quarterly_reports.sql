-- 0203: branch churches quarterly reports (Dec 2026).
-- Every branch submits one report per quarter (YYYY-Q1..Q4). All report
-- content fields are optional; branch + quarter identify the unique row.
-- The status field drives the submission checks (draft / submitted / reviewed).

CREATE TABLE IF NOT EXISTS church_quarterly_reports (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch                uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  zone                  uuid REFERENCES zones(id) ON DELETE SET NULL,
  quarter               text NOT NULL
                          CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  worship_activities    text,
  special_programs      text,
  outreach_evangelism   text,
  welfare_followup      text,
  member_care           text,
  infrastructure_status text,
  ongoing_projects      text,
  recent_projects       text,
  challenges            text,
  next_quarter_plan     text,
  testimony             text,
  other_notes           text,
  status                text NOT NULL DEFAULT 'draft'
                          CHECK (status IN ('draft', 'submitted', 'reviewed')),
  submitted_by          uuid,
  submitted_at          timestamptz,
  created_by            uuid,
  updated_by            uuid,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT church_quarterly_reports_branch_quarter_uidx UNIQUE (branch, quarter)
);
CREATE INDEX IF NOT EXISTS church_quarterly_reports_quarter_idx
  ON church_quarterly_reports (quarter);
CREATE INDEX IF NOT EXISTS church_quarterly_reports_branch_idx
  ON church_quarterly_reports (branch);
CREATE INDEX IF NOT EXISTS church_quarterly_reports_status_idx
  ON church_quarterly_reports (status);

COMMENT ON TABLE church_quarterly_reports IS
  'Branch churches quarterly reports (0203): worship, special programmes, outreach, welfare, infrastructure, challenges, next plan and testimony. All content fields optional.';

GRANT SELECT, INSERT, UPDATE, DELETE ON church_quarterly_reports TO directus_app;
REVOKE ALL ON church_quarterly_reports FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('church_quarterly_reports', 'clipboard-list',
          'Branch churches quarterly reports (0203).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('church_quarterly_reports','id'), ('church_quarterly_reports','branch'),
      ('church_quarterly_reports','zone'), ('church_quarterly_reports','quarter'),
      ('church_quarterly_reports','worship_activities'), ('church_quarterly_reports','special_programs'),
      ('church_quarterly_reports','outreach_evangelism'), ('church_quarterly_reports','welfare_followup'),
      ('church_quarterly_reports','member_care'), ('church_quarterly_reports','infrastructure_status'),
      ('church_quarterly_reports','ongoing_projects'), ('church_quarterly_reports','recent_projects'),
      ('church_quarterly_reports','challenges'), ('church_quarterly_reports','next_quarter_plan'),
      ('church_quarterly_reports','testimony'), ('church_quarterly_reports','other_notes'),
      ('church_quarterly_reports','status'), ('church_quarterly_reports','submitted_by'),
      ('church_quarterly_reports','submitted_at'), ('church_quarterly_reports','created_by'),
      ('church_quarterly_reports','updated_by'), ('church_quarterly_reports','created_at'),
      ('church_quarterly_reports','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
