-- 0219: multiple staff roles per portal user (Dec 2026).
--
-- directus_users.staff_roles is a JSON array of portal staff-role names
-- (built-in or custom). staff_role remains the primary/highest role for
-- legacy queries and maps to the single Directus role; login and scope read
-- staff_roles and union permissions across every assigned role.
-- Existing users are backfilled from their single staff_role.

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL THEN
    ALTER TABLE directus_users
      ADD COLUMN IF NOT EXISTS staff_roles jsonb NOT NULL DEFAULT '[]'::jsonb;
    UPDATE directus_users
       SET staff_roles = jsonb_build_array(staff_role)
     WHERE (staff_roles IS NULL OR staff_roles = '[]'::jsonb)
       AND staff_role IS NOT NULL
       AND staff_role <> '';
    BEGIN
      GRANT SELECT (staff_roles), INSERT (staff_roles), UPDATE (staff_roles)
        ON directus_users TO directus_app;
    EXCEPTION WHEN undefined_object THEN
      NULL;
    END;
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'directus_users', 'staff_roles'
    WHERE EXISTS (SELECT 1 FROM directus_fields WHERE collection='directus_users')
      AND NOT EXISTS (
        SELECT 1 FROM directus_fields
         WHERE collection='directus_users' AND field='staff_roles'
      );
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = fields || ',staff_roles'
     WHERE collection = 'directus_users'
       AND action = 'read'
       AND fields IS NOT NULL
       AND fields <> '*'
       AND NOT ('staff_roles' = ANY(string_to_array(fields, ',')));
  END IF;
END $$;
