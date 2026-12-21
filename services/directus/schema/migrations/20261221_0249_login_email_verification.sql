-- 0249: required login email verification for staff and member accounts.
--
-- Every portal sign-in must prove control of the account email address:
-- directus_users.email_verified_at records the verified state (cleared when
-- the login email changes), and login_email_verifications stores one-time
-- 6-digit code challenges (salted hash only, never the plaintext code).

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL THEN
    ALTER TABLE directus_users
      ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
    COMMENT ON COLUMN directus_users.email_verified_at IS
      'When the account email was verified through the login verification code. Cleared on email change.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS login_email_verifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES directus_users(id) ON DELETE CASCADE,
  email           varchar(255) NOT NULL CHECK (btrim(email) <> ''),
  code_hash       text NOT NULL CHECK (btrim(code_hash) <> ''),
  code_salt       text NOT NULL CHECK (btrim(code_salt) <> ''),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  attempt_count   integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0 AND attempt_count <= 5),
  consumed_at     timestamptz,
  request_ip_hash text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT login_email_verifications_expiry_bound
    CHECK (expires_at > requested_at AND expires_at <= requested_at + interval '15 minutes'),
  CONSTRAINT login_email_verifications_consumed_after_request
    CHECK (consumed_at IS NULL OR consumed_at >= requested_at)
);

CREATE INDEX IF NOT EXISTS login_email_verifications_user_idx
  ON login_email_verifications (user_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS login_email_verifications_email_idx
  ON login_email_verifications (lower(email), requested_at DESC);

COMMENT ON TABLE login_email_verifications IS
  'One-time email verification codes sent during portal login. Salted hashes only; expires <= 15 minutes; single-use consumed_at; max 5 attempts.';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL AND to_regclass('public.directus_users') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    SELECT 'directus_users', 'email_verified_at', 'datetime', '{}'::jsonb, true, false, 101, 'half',
           'Login email verification timestamp (set by the login verification code).'
     WHERE NOT EXISTS (
       SELECT 1 FROM directus_fields
        WHERE collection = 'directus_users' AND field = 'email_verified_at'
     );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    IF to_regclass('public.directus_users') IS NOT NULL THEN
      EXECUTE 'GRANT SELECT (email_verified_at), INSERT (email_verified_at), UPDATE (email_verified_at) ON directus_users TO directus_app';
    END IF;
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON login_email_verifications TO directus_app';
  END IF;
END $$;
