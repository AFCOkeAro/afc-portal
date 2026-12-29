-- 0244: Teacher's Conference calendar schedule + Sunday School combined /
-- extended flags (board Dec 2026).
--
-- Calendar reminders gain start_time/location and the dedicated
-- teachers_conference recurrence: every Saturday 11:00 AM, last Saturday
-- moved to Friday 6:00 PM, first Saturday of Jan/Apr/Jul/Oct Combined at a
-- configured location, first Saturday of Feb/Jun/Aug/Dec Zonal. Sunday
-- School registers gain combined_class (one teacher for combined classes)
-- and extended_into_devotional (Sunday School continued into Devotional).

ALTER TABLE calendar_reminders
  ADD COLUMN IF NOT EXISTS start_time text;
ALTER TABLE calendar_reminders
  ADD COLUMN IF NOT EXISTS location text;

ALTER TABLE calendar_reminders
  DROP CONSTRAINT IF EXISTS calendar_reminders_recurrence_check;
ALTER TABLE calendar_reminders
  ADD CONSTRAINT calendar_reminders_recurrence_check CHECK (recurrence IN (
    'none', 'daily', 'weekly', 'monthly_day', 'monthly_nth_weekday',
    'yearly', 'teachers_conference'
  ));
ALTER TABLE calendar_reminders
  DROP CONSTRAINT IF EXISTS calendar_reminders_start_time_check;
ALTER TABLE calendar_reminders
  ADD CONSTRAINT calendar_reminders_start_time_check
  CHECK (start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

GRANT SELECT, INSERT, UPDATE (start_time, location) ON calendar_reminders TO directus_app;

-- Default global Teacher's Conference series so the calendar shows the
-- schedule immediately; the combined location can be edited on the row.
INSERT INTO calendar_reminders (
  title, notes, category, start_date, recurrence, start_time, is_active
)
SELECT
  'Teacher''s Conference',
  'Every Saturday 11:00 AM. Last Saturday of the month moves to Friday 6:00 PM. First Saturday of January, April, July and October is Combined (set the location on this reminder). First Saturday of February, June, August and December is Zonal.',
  'teachers_conference',
  '2026-01-01',
  'teachers_conference',
  '11:00',
  true
WHERE NOT EXISTS (
  SELECT 1 FROM calendar_reminders
  WHERE category = 'teachers_conference'
    AND recurrence = 'teachers_conference'
);

ALTER TABLE sunday_school_registers
  ADD COLUMN IF NOT EXISTS combined_class boolean NOT NULL DEFAULT false;
ALTER TABLE sunday_school_registers
  ADD COLUMN IF NOT EXISTS extended_into_devotional boolean NOT NULL DEFAULT false;

GRANT SELECT, INSERT, UPDATE (combined_class, extended_into_devotional)
  ON sunday_school_registers TO directus_app;

COMMENT ON COLUMN sunday_school_registers.combined_class IS
  'Combined class Sunday (e.g. Seniors + Juniors with one teacher; each class still keeps its own register).';
COMMENT ON COLUMN sunday_school_registers.extended_into_devotional IS
  'Sunday School extended into the Adults Devotional Service; the devotional service is marked Extended Sunday School.';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('calendar_reminders', 'start_time'),
      ('calendar_reminders', 'location'),
      ('sunday_school_registers', 'combined_class'),
      ('sunday_school_registers', 'extended_into_devotional')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
