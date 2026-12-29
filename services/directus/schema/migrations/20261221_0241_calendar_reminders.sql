-- 0241: lightweight calendar reminders / recurring placeholders (board Dec 2026).
--
-- The board wants daily/weekly/monthly reminders on the calendar (Wednesday
-- Bible Study, monthly prayer meetings, Saturday Teachers Conference, a
-- wedding, special program or funeral placeholder) without creating a full
-- event with registration, schedule or check-in. A reminder is a repeating
-- series; occurrences can be moved or cancelled individually and the series
-- can be paused and resumed. Idempotent.

CREATE TABLE IF NOT EXISTS calendar_reminders (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title          text NOT NULL CHECK (length(btrim(title)) > 0),
  notes          text,
  category       text NOT NULL DEFAULT 'other' CHECK (category IN (
                   'bible_study', 'prayer_meeting', 'teachers_conference',
                   'wedding', 'special_program', 'funeral', 'other'
                 )),
  branch         uuid,
  zone           uuid,
  area           uuid,
  start_date     date NOT NULL,
  end_date       date,
  recurrence     text NOT NULL DEFAULT 'none' CHECK (recurrence IN (
                   'none', 'daily', 'weekly', 'monthly_day',
                   'monthly_nth_weekday', 'yearly'
                 )),
  interval_count integer NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 52),
  weekday        smallint CHECK (weekday IS NULL OR weekday BETWEEN 0 AND 6),
  day_of_month   smallint CHECK (day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31),
  nth            smallint CHECK (nth IS NULL OR nth IN (-1, 1, 2, 3, 4, 5)),
  month          smallint CHECK (month IS NULL OR month BETWEEN 1 AND 12),
  is_active      boolean NOT NULL DEFAULT true,
  paused_from    date,
  paused_until   date,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendar_reminders_end_after_start
    CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT calendar_reminders_pause_range
    CHECK (paused_from IS NULL OR paused_until IS NULL OR paused_until >= paused_from)
);

CREATE TABLE IF NOT EXISTS calendar_reminder_exceptions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reminder        uuid NOT NULL REFERENCES calendar_reminders(id) ON DELETE CASCADE,
  occurrence_date date NOT NULL,
  action          text NOT NULL CHECK (action IN ('moved', 'cancelled')),
  moved_to        date,
  note            text,
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendar_reminder_exceptions_once UNIQUE (reminder, occurrence_date),
  CONSTRAINT calendar_reminder_exceptions_move_shape
    CHECK ((action = 'moved' AND moved_to IS NOT NULL)
           OR (action = 'cancelled' AND moved_to IS NULL))
);

CREATE INDEX IF NOT EXISTS calendar_reminders_start_idx
  ON calendar_reminders (start_date);
CREATE INDEX IF NOT EXISTS calendar_reminders_branch_idx
  ON calendar_reminders (branch) WHERE branch IS NOT NULL;
CREATE INDEX IF NOT EXISTS calendar_reminders_zone_idx
  ON calendar_reminders (zone) WHERE zone IS NOT NULL;
CREATE INDEX IF NOT EXISTS calendar_reminders_area_idx
  ON calendar_reminders (area) WHERE area IS NOT NULL;
CREATE INDEX IF NOT EXISTS calendar_reminder_exceptions_reminder_idx
  ON calendar_reminder_exceptions (reminder);

COMMENT ON TABLE calendar_reminders IS
  'Lightweight calendar reminder series (0241): recurring placeholders without a full event, with optional pause range.';
COMMENT ON TABLE calendar_reminder_exceptions IS
  'Per-occurrence overrides for calendar_reminders (0241): move a single occurrence to another date or cancel it.';

GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_reminders TO directus_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_reminder_exceptions TO directus_app;
REVOKE ALL ON calendar_reminders FROM PUBLIC;
REVOKE ALL ON calendar_reminder_exceptions FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('calendar_reminders', 'bell-ring',
     'Lightweight calendar reminders and recurring series (0241).', false, false, 'all'),
    ('calendar_reminder_exceptions', 'calendar-x',
     'Per-occurrence moves and cancellations for calendar reminders (0241).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('calendar_reminders', 'id'), ('calendar_reminders', 'title'),
      ('calendar_reminders', 'notes'), ('calendar_reminders', 'category'),
      ('calendar_reminders', 'branch'), ('calendar_reminders', 'zone'),
      ('calendar_reminders', 'area'), ('calendar_reminders', 'start_date'),
      ('calendar_reminders', 'end_date'), ('calendar_reminders', 'recurrence'),
      ('calendar_reminders', 'interval_count'), ('calendar_reminders', 'weekday'),
      ('calendar_reminders', 'day_of_month'), ('calendar_reminders', 'nth'),
      ('calendar_reminders', 'month'), ('calendar_reminders', 'is_active'),
      ('calendar_reminders', 'paused_from'), ('calendar_reminders', 'paused_until'),
      ('calendar_reminders', 'created_by'), ('calendar_reminders', 'created_at'),
      ('calendar_reminders', 'updated_at'),
      ('calendar_reminder_exceptions', 'id'), ('calendar_reminder_exceptions', 'reminder'),
      ('calendar_reminder_exceptions', 'occurrence_date'),
      ('calendar_reminder_exceptions', 'action'), ('calendar_reminder_exceptions', 'moved_to'),
      ('calendar_reminder_exceptions', 'note'), ('calendar_reminder_exceptions', 'created_by'),
      ('calendar_reminder_exceptions', 'created_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;

-- Policy rows mirror the role matrix (portal routes also enforce scope in
-- code). Direct API callers are scoped by branch/zone and may see global rows.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL
     OR (
       SELECT count(*) FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'directus_permissions'
          AND column_name IN (
            'policy', 'collection', 'action', 'permissions',
            'validation', 'presets', 'fields'
          )
     ) < 7
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'directus_policies'
          AND column_name = 'name'
     ) THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, 'calendar_reminders', act.action,
    CASE
      WHEN pol.name = 'Zone Admin Policy' THEN
        '{"_or": [{"zone": {"_eq": "$CURRENT_USER.zone"}}, {"zone": {"_in": "$CURRENT_USER.zone_ids"}}, {"branch": {"_null": true}}]}'::jsonb
      WHEN pol.name = 'Branch Admin Policy' THEN
        '{"_or": [{"branch": {"_in": "$CURRENT_USER.branch_ids"}}, {"branch": {"_null": true}}]}'::jsonb
      WHEN pol.name IN ('Department Leader Policy', 'Volunteer Policy') THEN
        '{"_or": [{"branch": {"_in": "$CURRENT_USER.branch_ids"}}, {"branch": {"_null": true}}]}'::jsonb
      ELSE NULL
    END,
    NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('create'), ('read'), ('update'), ('delete')) AS act(action)
  WHERE (pol.name = 'Area Admin Policy')
     OR (pol.name = 'Zone Admin Policy' AND act.action IN ('create', 'read', 'update', 'delete'))
     OR (pol.name = 'Branch Admin Policy' AND act.action IN ('create', 'read', 'update'))
     OR (pol.name IN ('Department Leader Policy', 'Volunteer Policy') AND act.action = 'read')
  ON CONFLICT DO NOTHING;
END $$;
