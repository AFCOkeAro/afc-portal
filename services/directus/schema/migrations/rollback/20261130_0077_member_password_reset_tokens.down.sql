-- Rollback 0077: remove the member password reset token table and metadata.
--
-- This invalidates every outstanding reset link. Tokens are short-lived
-- (<= 60 minutes) and the route fails closed if the table is absent, so the
-- safe direction is to drop rather than leave a half-registered collection.

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'member_password_reset_tokens';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'member_password_reset_tokens';
  END IF;
END $$;

DROP TABLE IF EXISTS member_password_reset_tokens;
