-- Rollback for 0244.
DELETE FROM calendar_reminders
WHERE category = 'teachers_conference'
  AND recurrence = 'teachers_conference'
  AND title = 'Teacher''s Conference';

ALTER TABLE calendar_reminders
  DROP CONSTRAINT IF EXISTS calendar_reminders_start_time_check;
ALTER TABLE calendar_reminders
  DROP CONSTRAINT IF EXISTS calendar_reminders_recurrence_check;
ALTER TABLE calendar_reminders
  ADD CONSTRAINT calendar_reminders_recurrence_check CHECK (recurrence IN (
    'none', 'daily', 'weekly', 'monthly_day', 'monthly_nth_weekday', 'yearly'
  ));
ALTER TABLE calendar_reminders
  DROP COLUMN IF EXISTS location;
ALTER TABLE calendar_reminders
  DROP COLUMN IF EXISTS start_time;

ALTER TABLE sunday_school_registers
  DROP COLUMN IF EXISTS extended_into_devotional;
ALTER TABLE sunday_school_registers
  DROP COLUMN IF EXISTS combined_class;
