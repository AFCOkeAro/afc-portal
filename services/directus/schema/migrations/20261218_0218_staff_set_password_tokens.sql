-- 0218: staff set-password links reuse the reset-token table (Dec 2026).
--
-- Directus /users/invite validates role ids as UUIDv4 while every seeded
-- Directus role is UUIDv5, so inviting a new staff login through that
-- endpoint fails. The admin grant-access route creates the user directly and
-- sends a portal set-password link instead; token rows carry purpose='staff'
-- so the reset route skips the member/staff collision block only for tokens
-- minted by the admin-protected route. Public member requests still mint
-- purpose='member' (the default) and keep the collision refusal.

ALTER TABLE member_password_reset_tokens
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'member';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.member_password_reset_tokens'::regclass
       AND conname = 'member_password_reset_tokens_purpose_check'
  ) THEN
    ALTER TABLE member_password_reset_tokens
      ADD CONSTRAINT member_password_reset_tokens_purpose_check
      CHECK (purpose IN ('member', 'staff'));
  END IF;
END $$;

GRANT SELECT (purpose), INSERT (purpose), UPDATE (purpose)
  ON member_password_reset_tokens TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'member_password_reset_tokens', 'purpose'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'member_password_reset_tokens' AND field = 'purpose'
  );
END $$;
