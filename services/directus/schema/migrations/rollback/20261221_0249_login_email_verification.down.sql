-- Rollback 0249: login email verification.

DROP TABLE IF EXISTS login_email_verifications;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'directus_users'
       AND field = 'email_verified_at';
  END IF;
  IF to_regclass('public.directus_users') IS NOT NULL THEN
    ALTER TABLE directus_users DROP COLUMN IF EXISTS email_verified_at;
  END IF;
END $$;
