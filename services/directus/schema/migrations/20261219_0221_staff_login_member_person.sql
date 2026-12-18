-- 0221: staff login needs member_person on directus_users read policies (Dec 2026).
--
-- The portal login reads /users/me with the user's own token and enumerates
-- member_person (to link member accounts). Directus returns only `id` when a
-- requested field is not granted, so every non-admin staff policy without
-- member_person made /api/auth/login build a session with staffRole=none.
-- Append the field to every enumerated directus_users read policy (idempotent).
-- Fields='*' policies already expose it; non-read actions are untouched.

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields || ',member_person'
   WHERE collection = 'directus_users'
     AND action = 'read'
     AND fields IS NOT NULL
     AND fields <> '*'
     AND NOT ('member_person' = ANY(string_to_array(fields, ',')));
END $$;
