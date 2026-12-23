-- 0262: audited temporary per-user permission exceptions + preview audit.
--
-- Role profiles and scope decide the baseline; an administrator may record a
-- temporary per-user grant or revoke with a reason and an expiry. The portal
-- resolves active rows on every permission read, with deny-wins semantics.
-- Rows are never deleted: revoking stamps revoked_at/revoked_by so the record
-- remains auditable. permission_audit_log records exception changes and safe
-- effective-access previews without storing any credential material.

CREATE TABLE IF NOT EXISTS permission_exceptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL,
  collection  text NOT NULL CHECK (char_length(collection) BETWEEN 1 AND 128),
  action      text NOT NULL CHECK (action IN ('create', 'read', 'update', 'delete')),
  effect      text NOT NULL CHECK (effect IN ('grant', 'revoke')),
  reason      text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 500),
  expires_at  timestamptz NOT NULL,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  revoked_by  uuid,
  CONSTRAINT permission_exceptions_expiry_after_creation CHECK (expires_at > created_at),
  CONSTRAINT permission_exceptions_revoke_pair CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL)
    OR (revoked_at IS NOT NULL)
  )
);

COMMENT ON TABLE permission_exceptions IS
  'Temporary per-user permission grants/revokes with reason and expiry (0262). Deny wins; expired or revoked rows are ignored by permission reads.';

CREATE INDEX IF NOT EXISTS permission_exceptions_user_idx
  ON permission_exceptions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS permission_exceptions_active_idx
  ON permission_exceptions (user_id, collection, action)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS permission_audit_log (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id        uuid,
  target_user_id  uuid,
  event_type      text NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 64),
  summary         text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 500),
  detail          jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE permission_audit_log IS
  'Append-only audit trail for permission exceptions and effective-access previews (0262).';

CREATE INDEX IF NOT EXISTS permission_audit_log_target_idx
  ON permission_audit_log (target_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS permission_audit_log_created_idx
  ON permission_audit_log (created_at DESC);

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.permission_exceptions'::regclass
          AND conname = 'permission_exceptions_user_id_fkey'
     ) THEN
    ALTER TABLE permission_exceptions
      ADD CONSTRAINT permission_exceptions_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES directus_users(id) ON DELETE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON permission_exceptions TO directus_app;
    GRANT INSERT (user_id, collection, action, effect, reason, expires_at, created_by)
      ON permission_exceptions TO directus_app;
    GRANT UPDATE (revoked_at, revoked_by) ON permission_exceptions TO directus_app;
    GRANT SELECT, INSERT ON permission_audit_log TO directus_app;
  END IF;
END $$;

REVOKE ALL ON permission_exceptions FROM PUBLIC;
REVOKE ALL ON permission_audit_log FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('permission_exceptions', 'lock-open',
     'Temporary audited per-user permission exceptions (0262).', false, false, 'all'),
    ('permission_audit_log', 'history',
     'Permission exception and effective-access preview audit trail (0262).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('permission_exceptions', 'id'),
      ('permission_exceptions', 'user_id'),
      ('permission_exceptions', 'collection'),
      ('permission_exceptions', 'action'),
      ('permission_exceptions', 'effect'),
      ('permission_exceptions', 'reason'),
      ('permission_exceptions', 'expires_at'),
      ('permission_exceptions', 'created_by'),
      ('permission_exceptions', 'created_at'),
      ('permission_exceptions', 'revoked_at'),
      ('permission_exceptions', 'revoked_by'),
      ('permission_audit_log', 'id'),
      ('permission_audit_log', 'actor_id'),
      ('permission_audit_log', 'target_user_id'),
      ('permission_audit_log', 'event_type'),
      ('permission_audit_log', 'summary'),
      ('permission_audit_log', 'detail'),
      ('permission_audit_log', 'created_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
