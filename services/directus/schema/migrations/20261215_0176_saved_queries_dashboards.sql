-- 0176: Metabase-style saved queries + custom dashboards (Dec 2026).
--
-- A saved query is a validated JSON spec (source, filters, group-by,
-- measure, chart type) executed server-side by POST /api/queries/run
-- over whitelisted, scope-filtered registers — never raw SQL from the
-- browser. A custom dashboard is an ordered list of widgets pointing at
-- saved queries. Both are per-user documents (the 0147 dashboard_layouts
-- pattern): the portal routes are the writers, Directus policies mirror
-- the owner predicate. Idempotent; bare scratch DBs skip the meta rows.

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL THEN
    EXECUTE $ddl$
      CREATE TABLE IF NOT EXISTS saved_queries (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user"     uuid NOT NULL REFERENCES directus_users(id) ON DELETE CASCADE,
        name       text NOT NULL,
        description text,
        spec       jsonb NOT NULL DEFAULT '{}'::jsonb,
        chart_type text NOT NULL DEFAULT 'bar',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    $ddl$;
    EXECUTE $ddl$
      CREATE TABLE IF NOT EXISTS custom_dashboards (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user"     uuid NOT NULL REFERENCES directus_users(id) ON DELETE CASCADE,
        name       text NOT NULL,
        items      jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    $ddl$;
  ELSE
    EXECUTE $ddl$
      CREATE TABLE IF NOT EXISTS saved_queries (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user"     uuid NOT NULL,
        name       text NOT NULL,
        description text,
        spec       jsonb NOT NULL DEFAULT '{}'::jsonb,
        chart_type text NOT NULL DEFAULT 'bar',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    $ddl$;
    EXECUTE $ddl$
      CREATE TABLE IF NOT EXISTS custom_dashboards (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "user"     uuid NOT NULL,
        name       text NOT NULL,
        items      jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    $ddl$;
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE
  ("user", name, description, spec, chart_type, created_at, updated_at)
  ON saved_queries TO directus_app;
GRANT DELETE ON saved_queries TO directus_app;
GRANT SELECT, INSERT, UPDATE
  ("user", name, items, created_at, updated_at)
  ON custom_dashboards TO directus_app;
GRANT DELETE ON custom_dashboards TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('saved_queries', 'chart-column',
     'Per-user saved query specs for the query builder (0176).', true, false, 'all'),
    ('custom_dashboards', 'layout-dashboard',
     'Per-user custom dashboard widget lists over saved queries (0176).', true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES
      ('saved_queries', 'id'), ('saved_queries', 'user'), ('saved_queries', 'name'),
      ('saved_queries', 'description'), ('saved_queries', 'spec'),
      ('saved_queries', 'chart_type'), ('saved_queries', 'created_at'),
      ('saved_queries', 'updated_at'),
      ('custom_dashboards', 'id'), ('custom_dashboards', 'user'),
      ('custom_dashboards', 'name'), ('custom_dashboards', 'items'),
      ('custom_dashboards', 'created_at'), ('custom_dashboards', 'updated_at')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, col.collection, act.action,
    '{"user": {"_eq": "$CURRENT_USER.id"}}'::jsonb, NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('saved_queries'), ('custom_dashboards')) AS col(collection)
  CROSS JOIN (VALUES ('read'), ('create'), ('update'), ('delete')) AS act(action)
  WHERE pol.name IN (
    'Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy',
    'Department Leader Policy', 'Volunteer Policy',
    'Registration Assistant Policy', 'Super Admin Policy'
  )
  ON CONFLICT DO NOTHING;
END $$;
