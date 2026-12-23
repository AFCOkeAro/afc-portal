-- 0272: editable task checklist templates (batch 77).
--
-- The built-in task templates live in @afc/shared; this table stores a
-- per-template override so the Automations studio can edit a checklist
-- (label, description and ordered steps) without a deployment. Applying a
-- template reads the override when present, otherwise the code default.

CREATE TABLE IF NOT EXISTS task_template_overrides (
  template_key text PRIMARY KEY CHECK (char_length(btrim(template_key)) BETWEEN 1 AND 80),
  label        text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 160),
  description  text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 1000),
  steps        jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array'),
  updated_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE task_template_overrides IS
  'Editable overrides for built-in task checklist templates (0272); steps is an ordered JSON array of {title, priority, dueOffsetDays}.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON task_template_overrides TO directus_app;
    GRANT INSERT (template_key, label, description, steps, updated_by, updated_at)
      ON task_template_overrides TO directus_app;
    GRANT UPDATE (label, description, steps, updated_by, updated_at)
      ON task_template_overrides TO directus_app;
    GRANT DELETE ON task_template_overrides TO directus_app;
  END IF;
END $$;

REVOKE ALL ON task_template_overrides FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('task_template_overrides', 'list-checks',
     'Editable overrides for built-in task checklist templates (0272).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'task_template_overrides', v.field
    FROM (VALUES
      ('template_key'), ('label'), ('description'), ('steps'),
      ('updated_by'), ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'task_template_overrides' AND f.field = v.field
    );
  END IF;
END $$;
