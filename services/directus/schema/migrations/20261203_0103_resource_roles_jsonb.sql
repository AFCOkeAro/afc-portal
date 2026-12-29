-- 0103: store resource role lists as jsonb.
--
-- Directus sends a JS array for a jsonb field, but a text[] field expects a
-- Postgres array literal; a portal insert of ["branch_admin"] failed with
-- "malformed array literal". jsonb is the shape the API and the UI already
-- use, so convert the column and keep the same pairing rule.

ALTER TABLE event_resources
  DROP CONSTRAINT IF EXISTS event_resources_roles_pair;
ALTER TABLE event_resources
  ALTER COLUMN allowed_roles DROP DEFAULT;
ALTER TABLE event_resources
  ALTER COLUMN allowed_roles TYPE jsonb USING to_jsonb(allowed_roles);
ALTER TABLE event_resources
  ALTER COLUMN allowed_roles SET DEFAULT '[]'::jsonb;
ALTER TABLE event_resources
  ADD CONSTRAINT event_resources_roles_pair
  CHECK (
    (visibility = 'roles' AND jsonb_array_length(allowed_roles) > 0)
    OR (visibility <> 'roles' AND jsonb_array_length(allowed_roles) = 0)
  );
