-- 0147: per-user dashboard layout (cross-device customization).
--
-- The dashboard customization (Dec 2026) persisted to localStorage, which
-- tied the layout to one browser. This adds the server side: one jsonb
-- document per user; the client writes through and falls back to the
-- local copy when the server has none.

CREATE TABLE IF NOT EXISTS dashboard_layouts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user"     uuid NOT NULL UNIQUE REFERENCES directus_users(id) ON DELETE CASCADE,
  layout     jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE dashboard_layouts IS
  'Per-user dashboard customization (section order, hidden sections, personal link cards). One document per user; written by the portal self-service routes.';

GRANT SELECT, INSERT, UPDATE ("user", layout, updated_at) ON dashboard_layouts TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
VALUES ('dashboard_layouts', 'layout-dashboard',
  'Per-user dashboard customization documents.', true, false, 'all')
ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
VALUES
      ('dashboard_layouts', 'id'),
      ('dashboard_layouts', 'user'),
      ('dashboard_layouts', 'layout'),
      ('dashboard_layouts', 'updated_at')
ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- Self-service policy rows: a user may only touch their own document.
INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
SELECT pol.id, 'dashboard_layouts', act.action,
  '{"user": {"_eq": "$CURRENT_USER.id"}}'::jsonb, NULL, NULL, '*'
FROM directus_policies pol
CROSS JOIN (VALUES ('read'), ('create'), ('update')) AS act(action)
WHERE pol.name IN (
  'Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy',
  'Department Leader Policy', 'Volunteer Policy'
)
ON CONFLICT DO NOTHING;
