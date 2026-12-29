-- 0205: IF / ELSE automation rules with non-message actions (Dec 2026).
-- Rules hold conditions and ordered IF / ELSE actions (change person status,
-- change membership status, add to a group/department). Manual runs evaluate
-- matching people in the caller's scope and apply the chosen branch's actions.

CREATE TABLE IF NOT EXISTS automation_rules (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL CHECK (btrim(name) <> ''),
  description       text,
  branch            uuid REFERENCES branches(id) ON DELETE SET NULL,
  trigger_type      text NOT NULL DEFAULT 'manual'
                      CHECK (trigger_type IN ('manual', 'person_created', 'person_updated', 'scheduled')),
  conditions        jsonb NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(conditions) = 'array'),
  condition_match   text NOT NULL DEFAULT 'all'
                      CHECK (condition_match IN ('all', 'any')),
  if_actions        jsonb NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(if_actions) = 'array'),
  else_actions      jsonb NOT NULL DEFAULT '[]'::jsonb
                      CHECK (jsonb_typeof(else_actions) = 'array'),
  status            text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft', 'active', 'paused')),
  created_by        uuid,
  updated_by        uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  last_run_at       timestamptz,
  last_run_summary  jsonb
);
CREATE INDEX IF NOT EXISTS automation_rules_branch_idx ON automation_rules (branch);
CREATE INDEX IF NOT EXISTS automation_rules_status_idx ON automation_rules (status);

COMMENT ON TABLE automation_rules IS
  'IF/ELSE automation rules (0205): conditions on people fields plus non-message actions (status change, add to group/department).';

GRANT SELECT, INSERT, UPDATE, DELETE ON automation_rules TO directus_app;
REVOKE ALL ON automation_rules FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('automation_rules', 'git-branch-plus',
          'IF/ELSE automation rules with status and group actions (0205).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('automation_rules','id'), ('automation_rules','name'),
      ('automation_rules','description'), ('automation_rules','branch'),
      ('automation_rules','trigger_type'), ('automation_rules','conditions'),
      ('automation_rules','condition_match'), ('automation_rules','if_actions'),
      ('automation_rules','else_actions'), ('automation_rules','status'),
      ('automation_rules','created_by'), ('automation_rules','updated_by'),
      ('automation_rules','created_at'), ('automation_rules','updated_at'),
      ('automation_rules','last_run_at'), ('automation_rules','last_run_summary')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
