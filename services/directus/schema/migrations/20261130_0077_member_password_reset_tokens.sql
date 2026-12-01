-- 0077: member password reset / account-claim tokens (AFC-1314, parent AFC-1296).
--
-- The portal-owned reset flow (ADR-0014) mints a 32-byte CSPRNG token, stores
-- only HMAC-SHA256(sessionSecret, token), and emails the raw token in a link.
-- The table is deliberately separate from people/users: it is server-only
-- state, it must not appear in any member or public read policy, and it can be
-- pruned independently.
--
-- Security properties pinned here:
--   * token_hash is UNIQUE and non-empty; the raw token never has a column.
--   * expires_at is bounded to <= requested_at + 60 minutes (F1 pattern).
--   * used_at is either NULL or >= requested_at; the reset route consumes a
--     row with a single conditional PATCH and treats a zero-rowcount as a
--     replay/expiry failure.
--   * directus_app can SELECT/INSERT/UPDATE/DELETE the table; PUBLIC holds
--     nothing. The server token is the only caller.
--
-- The table is registered in Directus metadata only where the Directus system
-- schema exists (the scratch DB has no directus_collections); the guarded skip
-- is loud and the DB suite asserts the table itself.
--
-- Rollback: rollback/20261130_0077_member_password_reset_tokens.down.sql drops
-- the metadata rows and the table. Tokens are short-lived; a rollback after a
-- reset request invalidates outstanding links, which is the safe direction.

-- ---------------------------------------------------------------------------
-- 0. Bootstrap roles exist (0001/0002 pattern). Only GRANT/REVOKE below.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_missing text;
BEGIN
  SELECT string_agg(r, ', ') INTO v_missing
    FROM unnest(ARRAY['directus_migrator', 'directus_app']) AS r
   WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION
      'bootstrap role(s) % are missing. They are provisioned by the cluster-owner '
      'bootstrap step BEFORE the migration sequence (ADR-0002).',
      v_missing
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. The token table.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS member_password_reset_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person        uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  token_hash    text NOT NULL CHECK (btrim(token_hash) <> ''),
  requested_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  used_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_password_reset_tokens_expiry_bound
    CHECK (expires_at > requested_at
       AND expires_at <= requested_at + interval '60 minutes'),
  CONSTRAINT member_password_reset_tokens_used_after_request
    CHECK (used_at IS NULL OR used_at >= requested_at)
);

COMMENT ON TABLE member_password_reset_tokens IS
  'Member password reset/claim tokens (AFC-1314). HMAC-SHA256(sessionSecret, token) only; no raw token column. Expiry <= requested_at + 60 min; single-use via used_at. Pruned on each new request; server-only.';

CREATE UNIQUE INDEX IF NOT EXISTS member_password_reset_tokens_hash_uniq
  ON member_password_reset_tokens (token_hash);
CREATE INDEX IF NOT EXISTS member_password_reset_tokens_person_idx
  ON member_password_reset_tokens (person);
CREATE INDEX IF NOT EXISTS member_password_reset_tokens_expires_idx
  ON member_password_reset_tokens (expires_at);

-- ---------------------------------------------------------------------------
-- 2. Directus metadata. The collection is hidden from Studio; only the
--    server token calls /items/member_password_reset_tokens.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RAISE NOTICE
      'Skipping 0077 Directus metadata: directus_collections not present (not a Directus database).';
    RETURN;
  END IF;

  INSERT INTO directus_collections
    (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('member_password_reset_tokens', 'lock',
     'Member password reset/claim tokens (AFC-1314). Server-only; hidden from Studio.',
     true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  DELETE FROM directus_fields WHERE collection = 'member_password_reset_tokens';

  INSERT INTO directus_fields
    (collection, field, special, interface, readonly, hidden, sort, width)
  VALUES
    ('member_password_reset_tokens', 'id',            NULL, 'input', true,  true,  1, 'full'),
    ('member_password_reset_tokens', 'person',        NULL, 'input', false, false, 2, 'full'),
    ('member_password_reset_tokens', 'token_hash',    NULL, 'input', true,  true,  3, 'full'),
    ('member_password_reset_tokens', 'requested_at',  NULL, 'datetime', true, false, 4, 'half'),
    ('member_password_reset_tokens', 'expires_at',    NULL, 'datetime', true, false, 5, 'half'),
    ('member_password_reset_tokens', 'used_at',       NULL, 'datetime', true, false, 6, 'half'),
    ('member_password_reset_tokens', 'created_at',    NULL, 'datetime', true,  true,  7, 'half');
END $$;

-- ---------------------------------------------------------------------------
-- 3. Grants. The table is server-only; no member/public policy is added.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON member_password_reset_tokens TO directus_app;
REVOKE ALL ON member_password_reset_tokens FROM PUBLIC;
