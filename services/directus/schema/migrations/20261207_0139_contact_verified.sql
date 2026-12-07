-- 0139: contact verification stamps on people.
--
-- Dead emails and phone numbers are only detectable with a round-trip:
-- the welcome email carries a one-click confirm link (stateless HMAC
-- token, 30 days) that stamps email_verified_at, and a WhatsApp delivery
-- receipt to the person's number stamps phone_verified_at. No OTP
-- channel, no new table — both stamps are nullable timestamps, null
-- meaning unverified. The people list filters on them so the office can
-- work the suspected-dead contacts instead of guessing.

ALTER TABLE people ADD COLUMN IF NOT EXISTS email_verified_at timestamptz NULL;
ALTER TABLE people ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz NULL;

COMMENT ON COLUMN people.email_verified_at IS
  'Welcome-email confirm link clicked (stateless HMAC token, 30 days). Null = unverified; the office treats old unverified addresses as suspected dead.';
COMMENT ON COLUMN people.phone_verified_at IS
  'WhatsApp delivery receipt reached this number (ticket or template leg). Null = unverified; persistent failures stay null rather than stamping.';

GRANT SELECT (email_verified_at, phone_verified_at),
  INSERT (email_verified_at, phone_verified_at),
  UPDATE (email_verified_at, phone_verified_at)
  ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0139 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'email_verified_at'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'email_verified_at', 'datetime', '{}'::jsonb, true, false, 100, 'half',
       'Welcome-email confirm link clicked. Null = unverified.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'phone_verified_at'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'phone_verified_at', 'datetime', '{}'::jsonb, true, false, 101, 'half',
       'WhatsApp delivery receipt reached this number. Null = unverified.');
  END IF;
END $$;
