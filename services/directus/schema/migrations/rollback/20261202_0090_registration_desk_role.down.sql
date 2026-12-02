-- Rollback for 0090: remove the Registration Desk policy and role.
DELETE FROM directus_permissions
 WHERE policy = '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02';
DELETE FROM directus_access
 WHERE role = '5f1c2f8e-4a7b-4d61-9c3e-2b7a6d5e4f01'
    OR policy = '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02';
DELETE FROM directus_policies WHERE id = '7a2d3c4e-5b6f-4a81-9d20-3c4e5f6a7b02';
DELETE FROM directus_roles WHERE id = '5f1c2f8e-4a7b-4d61-9c3e-2b7a6d5e4f01';
