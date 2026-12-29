-- 0228: allow staff password reset tokens for accounts without a people row.
-- The token subject is now either a person (member claim/reset) or a Directus
-- user (staff reset), so admin@afcokearo.org and similar staff accounts can
-- reset their password from /staff/forgot or the admin profile action.
ALTER TABLE member_password_reset_tokens
  ALTER COLUMN person DROP NOT NULL;

ALTER TABLE member_password_reset_tokens
  ADD COLUMN IF NOT EXISTS directus_user uuid;

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.member_password_reset_tokens'::regclass
          AND conname = 'member_password_reset_tokens_directus_user_fkey'
     ) THEN
    ALTER TABLE member_password_reset_tokens
      ADD CONSTRAINT member_password_reset_tokens_directus_user_fkey
      FOREIGN KEY (directus_user) REFERENCES directus_users(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS member_password_reset_tokens_directus_user_idx
  ON member_password_reset_tokens (directus_user);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.member_password_reset_tokens'::regclass
       AND conname = 'member_password_reset_tokens_subject_check'
  ) THEN
    ALTER TABLE member_password_reset_tokens
      ADD CONSTRAINT member_password_reset_tokens_subject_check
      CHECK (person IS NOT NULL OR directus_user IS NOT NULL);
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'member_password_reset_tokens', 'directus_user'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
       WHERE collection = 'member_password_reset_tokens'
         AND field = 'directus_user'
    );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    EXECUTE 'GRANT SELECT (directus_user), INSERT (directus_user), UPDATE (directus_user) ON member_password_reset_tokens TO directus_app';
  END IF;
END $$;
