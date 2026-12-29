-- 0091: session public visibility and checkout flag (owner request 2026-12-02).
--
-- Sessions already are attendance_sessions. Two operational flags:
--   public_visible    - include this session on the public event schedule
--   requires_checkout - this is an outdoor/off-site session where the desk
--                       must account for everyone returning
--
-- The public event route now projects public_visible sessions only. Check-in
-- and unit reports keep reading every session regardless of the flag.

ALTER TABLE attendance_sessions
  ADD COLUMN IF NOT EXISTS public_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS requires_checkout boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN attendance_sessions.public_visible IS
  'AFC-1359: show this session on the public event schedule. Staff check-in and reports always see it.';
COMMENT ON COLUMN attendance_sessions.requires_checkout IS
  'AFC-1359: outdoor/off-site session where attendees must be checked back in.';

GRANT INSERT (public_visible, requires_checkout) ON attendance_sessions TO directus_app;
GRANT UPDATE (public_visible, requires_checkout) ON attendance_sessions TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0091 Directus field metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='attendance_sessions' AND field='public_visible') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('attendance_sessions','public_visible','boolean','{}'::jsonb,false,false,70,'half',
      'Show on the public event schedule.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='attendance_sessions' AND field='requires_checkout') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('attendance_sessions','requires_checkout','boolean','{}'::jsonb,false,false,71,'half',
      'Outdoor/off-site session requiring return check-out.');
  END IF;
END $$;
