ALTER TABLE event_resources DROP CONSTRAINT IF EXISTS event_resources_roles_pair;
ALTER TABLE event_resources
  ALTER COLUMN allowed_roles DROP DEFAULT;
ALTER TABLE event_resources
  ALTER COLUMN allowed_roles TYPE text[] USING ARRAY(
    SELECT jsonb_array_elements_text(allowed_roles)
  );
ALTER TABLE event_resources
  ALTER COLUMN allowed_roles SET DEFAULT '{}';
ALTER TABLE event_resources
  ADD CONSTRAINT event_resources_roles_pair
  CHECK (
    (visibility = 'roles' AND cardinality(allowed_roles) > 0)
    OR (visibility <> 'roles' AND cardinality(allowed_roles) = 0)
  );
