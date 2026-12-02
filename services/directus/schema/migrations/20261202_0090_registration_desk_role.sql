-- 0090: Registration Desk role and policy (owner request 2026-12-02).
--
-- A registration-desk login can see the event and the branch registration
-- rows, and can update those rows for check-in. It cannot create registrations,
-- read people, edit events, or touch finance/attendance configuration.
--
-- Directus role/policy tables exist in production; the migration scratch
-- database does not create them, so the whole block is guarded and loud.

DO $$
BEGIN
  IF to_regclass('public.directus_roles') IS NULL
     OR to_regclass('public.directus_policies') IS NULL
     OR to_regclass('public.directus_access') IS NULL
     OR to_regclass('public.directus_permissions') IS NULL THEN
    RAISE NOTICE 'Skipping 0090 Registration Desk role: Directus role tables not present.';
    RETURN;
  END IF;

INSERT INTO directus_roles (id, name, icon, description)
VALUES (
  '5f1c2f8e-4a7b-4d61-9c3e-2b7a6d5e4f01',
  'Registration Desk',
  'how_to_reg',
  'Check-in desk: branch registration lookup and check-in only.'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO directus_policies
  (id, name, icon, description, admin_access, app_access, enforce_tfa)
VALUES (
  '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02',
  'Registration Desk policy',
  'how_to_reg',
  'Least-privilege check-in desk policy (AFC-1359).',
  false,
  true,
  false
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO directus_access (id, role, policy, sort)
SELECT gen_random_uuid(), '5f1c2f8e-4a7b-4d61-9c3e-2b7a6d5e4f01',
       '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02', 1
WHERE NOT EXISTS (
  SELECT 1 FROM directus_access
   WHERE role = '5f1c2f8e-4a7b-4d61-9c3e-2b7a6d5e4f01'
     AND policy = '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
);

INSERT INTO directus_permissions (collection, action, fields, permissions, validation, presets, policy)
SELECT 'branches', 'read', '*', NULL, NULL, NULL,
       '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
WHERE NOT EXISTS (
  SELECT 1 FROM directus_permissions
   WHERE policy='7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
     AND collection='branches' AND action='read'
);

INSERT INTO directus_permissions (collection, action, fields, permissions, validation, presets, policy)
SELECT 'events', 'read', '*', NULL, NULL, NULL,
       '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
WHERE NOT EXISTS (
  SELECT 1 FROM directus_permissions
   WHERE policy='7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
     AND collection='events' AND action='read'
);

INSERT INTO directus_permissions (collection, action, fields, permissions, validation, presets, policy)
SELECT 'event_registrations', 'read', '*',
       '{"branch":{"_in":"$CURRENT_USER.branch_ids"}}'::json, NULL, NULL,
       '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
WHERE NOT EXISTS (
  SELECT 1 FROM directus_permissions
   WHERE policy='7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
     AND collection='event_registrations' AND action='read'
);

INSERT INTO directus_permissions (collection, action, fields, permissions, validation, presets, policy)
SELECT 'event_registrations', 'update', '*',
       '{"branch":{"_in":"$CURRENT_USER.branch_ids"}}'::json, NULL, NULL,
       '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
WHERE NOT EXISTS (
  SELECT 1 FROM directus_permissions
   WHERE policy='7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
     AND collection='event_registrations' AND action='update'
);

INSERT INTO directus_permissions (collection, action, fields, permissions, validation, presets, policy)
SELECT 'directus_users', 'read',
       'id,email,first_name,last_name,staff_role,status,role,branch,branch_ids,department_ids,person,area,zone,zone_ids',
       '{"id":{"_eq":"$CURRENT_USER.id"}}'::json, NULL, NULL,
       '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
WHERE NOT EXISTS (
  SELECT 1 FROM directus_permissions
   WHERE policy='7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02'
     AND collection='directus_users' AND action='read'
);
END $$;
