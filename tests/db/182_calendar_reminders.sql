-- Suite 182: lightweight calendar reminders (0241).
\i services/directus/schema/migrations/20261221_0241_calendar_reminders.sql
\i services/directus/schema/migrations/20261221_0241_calendar_reminders.sql
DO $$
DECLARE
  v_reminder uuid;
  v_exception uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.calendar_reminders') IS NOT NULL
    AND to_regclass('public.calendar_reminder_exceptions') IS NOT NULL,
    'calendar_reminders', 'reminder series and exception tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.calendar_reminders', 'SELECT, INSERT, UPDATE, DELETE')
    AND has_table_privilege('directus_app', 'public.calendar_reminder_exceptions', 'SELECT, INSERT, UPDATE, DELETE'),
    'calendar_reminders', 'directus_app holds CRUD grants on reminders');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.calendar_reminders'::regclass
        AND conname = 'calendar_reminders_end_after_start')
    AND EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.calendar_reminder_exceptions'::regclass
        AND conname = 'calendar_reminder_exceptions_move_shape'),
    'calendar_reminders', 'date and move-shape constraints are present');

  INSERT INTO calendar_reminders (title, start_date, recurrence, weekday, interval_count)
    VALUES ('Wednesday Bible Study', DATE '2026-01-07', 'weekly', 3, 1)
    RETURNING id INTO v_reminder;
  INSERT INTO calendar_reminder_exceptions (reminder, occurrence_date, action, moved_to)
    VALUES (v_reminder, DATE '2026-02-04', 'moved', DATE '2026-02-05')
    RETURNING id INTO v_exception;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM calendar_reminder_exceptions WHERE reminder = v_reminder) = 1,
    'calendar_reminders', 'a moved occurrence is stored once');

  PERFORM test_support.assert_raises(NULL,
    format($q$INSERT INTO calendar_reminder_exceptions (reminder, occurrence_date, action, moved_to)
             VALUES (%L, DATE '2026-03-04', 'cancelled', DATE '2026-03-05')$q$, v_reminder),
    '23514', 'calendar_reminders', 'cancelled exceptions cannot carry moved_to');
  PERFORM test_support.assert_raises(NULL,
    format($q$INSERT INTO calendar_reminders (title, start_date, recurrence) VALUES ('Bad', DATE '2026-01-01', 'yearly_x')$q$),
    '23514', 'calendar_reminders', 'unknown recurrence is rejected');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name IN ('calendar_reminders', 'calendar_reminder_exceptions')
        AND grantee = 'PUBLIC') = 0,
    'calendar_reminders', 'PUBLIC holds nothing on the reminder tables');

  DELETE FROM calendar_reminder_exceptions WHERE id = v_exception;
  DELETE FROM calendar_reminders WHERE id = v_reminder;
END $$;
