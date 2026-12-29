-- 0097: annual profile verification stamp (owner request 2026-12-02).
--
-- A member must carry a complete address before submitting a membership or an
-- event registration. `profile_verified_at` records the last time the member
-- confirmed the record is still correct; the portal asks again after a year.
--
-- Existing rows start NULL, so every current member is asked once on the next
-- sign-in, and the prompt is also where a legacy incomplete address is fixed.
-- The column is read/written only by the server token, never by a member
-- session or a staff role.

ALTER TABLE people ADD COLUMN IF NOT EXISTS profile_verified_at timestamptz;

COMMENT ON COLUMN people.profile_verified_at IS
  'AFC-1367: last time the member confirmed their profile is still correct. Null means never verified.';

GRANT INSERT (profile_verified_at), UPDATE (profile_verified_at)
  ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261202_0097 Directus field metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'profile_verified_at'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'profile_verified_at', 'datetime', '{}'::jsonb, true, false, 72, 'half',
       'Last annual profile verification. Null = never verified.');
  END IF;
END $$;
