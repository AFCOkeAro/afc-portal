-- Rollback 0247: event and session check-in windows.

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_checkin_opens_minutes_before_check;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_session_checkin_cutoff_minutes_after_start_check;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_session_list_hide_minutes_after_end_check;

ALTER TABLE events
  DROP COLUMN IF EXISTS checkin_opens_minutes_before,
  DROP COLUMN IF EXISTS session_checkin_cutoff_minutes_after_start,
  DROP COLUMN IF EXISTS session_list_hide_minutes_after_end;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection = 'events'
     AND field IN (
       'checkin_opens_minutes_before',
       'session_checkin_cutoff_minutes_after_start',
       'session_list_hide_minutes_after_end'
     );
END $$;
