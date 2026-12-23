-- Rollback for 0272_task_template_overrides.sql (batch 77).
-- Refuse while edited overrides exist so customised checklists are not lost.

DO $$
DECLARE
  v_count integer := 0;
BEGIN
  IF to_regclass('public.task_template_overrides') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_count FROM task_template_overrides;
  IF v_count > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back task template overrides: % edited checklist(s) exist. Export them first.',
      v_count;
  END IF;
END $$;

DROP TABLE IF EXISTS task_template_overrides;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'task_template_overrides';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'task_template_overrides';
  END IF;
END $$;
