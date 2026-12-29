-- 0099: resource access control.
--
-- Programme materials were approved-or-hidden only. The board asked for
-- private resources and role-specific access, so a row now carries a
-- visibility class and, for 'roles', the staff roles allowed to see it.
--
--   public   -- approved rows may appear on the public event page
--   staff    -- any event_resources reader (the default)
--   roles    -- readers whose staff role is listed
--   managers -- only callers with event_resources update
--
-- Existing approved rows keep their current public behaviour: the default is
-- 'public'. A manager can tighten any row afterwards.

ALTER TABLE event_resources
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'public';
ALTER TABLE event_resources
  ADD COLUMN IF NOT EXISTS allowed_roles jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE event_resources
  DROP CONSTRAINT IF EXISTS event_resources_visibility_check;
ALTER TABLE event_resources
  ADD CONSTRAINT event_resources_visibility_check
  CHECK (visibility IN ('public', 'staff', 'roles', 'managers'));

ALTER TABLE event_resources
  DROP CONSTRAINT IF EXISTS event_resources_roles_pair;
ALTER TABLE event_resources
  ADD CONSTRAINT event_resources_roles_pair
  CHECK (
    (visibility = 'roles' AND jsonb_array_length(allowed_roles) > 0)
    OR (visibility <> 'roles' AND jsonb_array_length(allowed_roles) = 0)
  );

CREATE INDEX IF NOT EXISTS event_resources_visibility_idx
  ON event_resources (event, visibility);

GRANT INSERT (visibility, allowed_roles) ON event_resources TO directus_app;
GRANT UPDATE (visibility, allowed_roles) ON event_resources TO directus_app;
