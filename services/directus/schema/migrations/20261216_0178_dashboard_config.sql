-- 0178: custom dashboard configuration (Dec 2026).
--
-- Metabase-style dashboards: alongside the widget list (items), a dashboard
-- carries a validated config document — description, filter definitions
-- (date range / branch / zone / gender / age group) and section headings.
-- Stored as jsonb so the settings can grow without further DDL; the portal
-- routes validate the shape. Widgets carry an optional section id inside
-- items (no schema change). Idempotent; bare scratch DBs skip meta rows.

ALTER TABLE custom_dashboards
  ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}'::jsonb;

GRANT SELECT, INSERT, UPDATE (config) ON custom_dashboards TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES ('custom_dashboards', 'config')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
