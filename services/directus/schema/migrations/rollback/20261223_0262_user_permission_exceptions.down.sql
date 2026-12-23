-- rollback/20261223_0262_user_permission_exceptions.down.sql
-- Reversal for 20261223_0262_user_permission_exceptions.sql (batch 59).

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections
     WHERE collection IN ('permission_exceptions', 'permission_audit_log');
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection IN ('permission_exceptions', 'permission_audit_log');
  END IF;
END $$;

DROP TABLE IF EXISTS permission_audit_log;
DROP TABLE IF EXISTS permission_exceptions;
