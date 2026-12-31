-- Rollback for 0305_editable_service_templates.sql.
-- Refuse while edited overrides exist so customised service templates are not lost.
DO $$
DECLARE
  v_count integer := 0;
BEGIN
  IF to_regclass('public.service_template_overrides') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_count FROM service_template_overrides;
  IF v_count > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back service template overrides: % edited template(s) exist. Export them first.',
      v_count;
  END IF;
END $$;

DROP TABLE IF EXISTS service_template_overrides;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'service_template_overrides';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'service_template_overrides';
  END IF;
END $$;
