-- 0271: AVS quarterly report narrative fields (batch 76).
--
-- The quarterly report metrics are computed live from outreach locations,
-- secretaries, people and their ministry memberships. This table stores the
-- per-period, per-scope narrative fields (challenges and victory
-- experience / testimony) so they survive across sessions.

CREATE TABLE IF NOT EXISTS avs_quarterly_reports (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period            text NOT NULL
                    CHECK (period ~ '^[0-9]{4}-Q[1-4]$'),
  branch            uuid REFERENCES branches(id) ON DELETE SET NULL,
  area              uuid REFERENCES areas(id) ON DELETE SET NULL,
  scope_key         text NOT NULL,
  challenges        text,
  victory_testimony text,
  updated_by        uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT avs_quarterly_reports_scope_period_key UNIQUE (scope_key, period)
);

COMMENT ON TABLE avs_quarterly_reports IS
  'AVS quarterly report narrative fields (0271): challenges and victory experience/testimony per scope_key (branch/area/all) and quarter period.';

CREATE INDEX IF NOT EXISTS avs_quarterly_reports_period_idx
  ON avs_quarterly_reports (period);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON avs_quarterly_reports TO directus_app;
    GRANT INSERT (period, branch, area, scope_key, challenges, victory_testimony, updated_by, updated_at)
      ON avs_quarterly_reports TO directus_app;
    GRANT UPDATE (period, branch, area, scope_key, challenges, victory_testimony, updated_by, updated_at)
      ON avs_quarterly_reports TO directus_app;
    GRANT DELETE ON avs_quarterly_reports TO directus_app;
  END IF;
END $$;

REVOKE ALL ON avs_quarterly_reports FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('avs_quarterly_reports', 'clipboard-list',
     'AVS quarterly report narrative fields (0271).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'avs_quarterly_reports', v.field
    FROM (VALUES
      ('id'), ('period'), ('branch'), ('area'), ('scope_key'),
      ('challenges'), ('victory_testimony'), ('updated_by'),
      ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'avs_quarterly_reports' AND f.field = v.field
    );
  END IF;
END $$;
