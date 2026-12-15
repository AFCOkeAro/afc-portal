-- 0174: per-day unit reports + testimony moderation status.
--
-- Board Dec 2026 (reference screenshots in hand): an area-wide event
-- held in every branch reports per day at Area / Zone / Branch level —
-- coverage (who reported, who is missing), attendance, blessings,
-- newcomers, plus event-defined extra questions (events.report_fields,
-- same shape as feedback questions). One row per (event, day, level,
-- unit); re-submitting replaces the unit's row (route upsert).
--
-- event_testimonies gains a moderation status (new/approved/hidden);
-- public submissions land as 'new'.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS report_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE event_testimonies
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'approved', 'hidden'));

CREATE TABLE IF NOT EXISTS event_unit_reports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event         uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  day           date NOT NULL,
  level         text NOT NULL CHECK (level IN ('area', 'zone', 'branch')),
  unit_id       uuid,
  unit_key      text NOT NULL,
  unit_label    text NOT NULL,
  attendance    integer NOT NULL DEFAULT 0 CHECK (attendance >= 0),
  blessings     integer NOT NULL DEFAULT 0 CHECK (blessings >= 0),
  newcomers     integer NOT NULL DEFAULT 0 CHECK (newcomers >= 0),
  answers       jsonb,
  submitted_by  uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_unit_reports_unit_key
    CHECK (unit_key <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS event_unit_reports_unit_unique
  ON event_unit_reports (event, day, level, unit_key);
CREATE INDEX IF NOT EXISTS event_unit_reports_event_idx
  ON event_unit_reports (event, day);

COMMENT ON TABLE event_unit_reports IS
  'Per-day unit reports for area-wide events (0174): one row per event/day/level/unit with attendance, blessings, newcomers and custom answers.';

GRANT SELECT (report_fields), INSERT (report_fields), UPDATE (report_fields)
  ON events TO directus_app;
GRANT SELECT (status), INSERT (status), UPDATE (status)
  ON event_testimonies TO directus_app;
GRANT SELECT ON event_unit_reports TO directus_app;
GRANT INSERT (event, day, level, unit_id, unit_key, unit_label, attendance,
              blessings, newcomers, answers, submitted_by),
       UPDATE (unit_label, attendance, blessings, newcomers, answers,
               submitted_by, updated_at)
  ON event_unit_reports TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_unit_reports', 'clipboard-check',
     'Per-day area/zone/branch unit reports for events (0174).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES
      ('events', 'report_fields'),
      ('event_testimonies', 'status'),
      ('event_unit_reports', 'id'), ('event_unit_reports', 'event'),
      ('event_unit_reports', 'day'), ('event_unit_reports', 'level'),
      ('event_unit_reports', 'unit_id'), ('event_unit_reports', 'unit_key'),
      ('event_unit_reports', 'unit_label'), ('event_unit_reports', 'attendance'),
      ('event_unit_reports', 'blessings'), ('event_unit_reports', 'newcomers'),
      ('event_unit_reports', 'answers'), ('event_unit_reports', 'submitted_by'),
      ('event_unit_reports', 'created_at'), ('event_unit_reports', 'updated_at')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT policy, 'event_unit_reports', action, permissions, validation, presets, fields
  FROM directus_permissions WHERE collection = 'event_expenses'
  ON CONFLICT DO NOTHING;
END $$;
