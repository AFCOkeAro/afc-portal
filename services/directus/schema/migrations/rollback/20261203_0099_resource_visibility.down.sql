DROP INDEX IF EXISTS event_resources_visibility_idx;
ALTER TABLE event_resources DROP CONSTRAINT IF EXISTS event_resources_roles_pair;
ALTER TABLE event_resources DROP CONSTRAINT IF EXISTS event_resources_visibility_check;
ALTER TABLE event_resources DROP COLUMN IF EXISTS allowed_roles;
ALTER TABLE event_resources DROP COLUMN IF EXISTS visibility;
