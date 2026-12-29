-- 0183: event Invite-a-Friend toggle + private event role access (Dec 2026).
--
-- events.invite_a_friend_enabled already existed (0021) but was never wired
-- to the form or invite routes; default stays on for existing events
-- because the feature behaved as always-on before this migration.
-- events.is_private + events.private_roles restrict a private event to
-- selected staff roles (super_admin always allowed). Idempotent.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false;
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS private_roles jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_private_roles_array_check'
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_private_roles_array_check
      CHECK (jsonb_typeof(private_roles) = 'array');
  END IF;
END $$;

ALTER TABLE events ALTER COLUMN invite_a_friend_enabled SET DEFAULT true;
UPDATE events SET invite_a_friend_enabled = true WHERE invite_a_friend_enabled IS DISTINCT FROM true;

GRANT SELECT (is_private, private_roles), INSERT (is_private, private_roles),
      UPDATE (is_private, private_roles)
  ON events TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'events', v.field
  FROM (VALUES ('is_private'), ('private_roles'), ('invite_a_friend_enabled')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'events' AND f.field = v.field
  );
END $$;
