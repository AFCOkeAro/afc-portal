-- 0151: Sunday School enrolments join (0149 follow-up from smoke test).
--
-- people.sunday_school_class is a TEXT level tag
-- ('senior'|'junior'|'elementary'|'nursery', check-constrained, 665 rows
-- populated on prod) — it is NOT a class FK, and enrolment writes against
-- it failed the check constraint in smoke tests. Class membership gets
-- its own join instead, one current class per person:
--
--   sunday_school_enrolments (person UNIQUE, class, branch, zone, ...)
--
-- branch/zone denormalised from the class placement (branch classes) or
-- the person's branch (area classes) so Directus policies scope rows the
-- same way as registers. The level tag on people is untouched and keeps
-- feeding placement/profile labels. Idempotent throughout.

CREATE TABLE IF NOT EXISTS sunday_school_enrolments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person      uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  class       uuid NOT NULL REFERENCES sunday_school_classes(id) ON DELETE CASCADE,
  branch      uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone        uuid REFERENCES zones(id) ON DELETE SET NULL,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  enrolled_by uuid,
  UNIQUE (person)
);
COMMENT ON TABLE sunday_school_enrolments IS
  'Current Sunday School class enrolment per person (one class at a time; enforced strictly by age at the portal route).';

GRANT SELECT ON sunday_school_enrolments TO directus_app;
GRANT INSERT (person, class, branch, zone, enrolled_by),
       UPDATE (class, branch, zone)
  ON sunday_school_enrolments TO directus_app;
GRANT DELETE ON sunday_school_enrolments TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
VALUES
  ('sunday_school_enrolments', 'graduation-cap',
   'Current Sunday School class enrolment per person.', false, false, 'all')
ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
VALUES
      ('sunday_school_enrolments', 'id'), ('sunday_school_enrolments', 'person'),
      ('sunday_school_enrolments', 'class'), ('sunday_school_enrolments', 'branch'),
      ('sunday_school_enrolments', 'zone'), ('sunday_school_enrolments', 'enrolled_at'),
      ('sunday_school_enrolments', 'enrolled_by')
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
  SELECT pol.id, 'sunday_school_enrolments', act.action,
    CASE
      WHEN pol.name = 'Zone Admin Policy' THEN
        '{"_or": [{"zone": {"_eq": "$CURRENT_USER.zone"}}, {"zone": {"_in": "$CURRENT_USER.zone_ids"}}]}'::jsonb
      WHEN pol.name IN ('Branch Admin Policy', 'Department Leader Policy', 'Volunteer Policy') THEN
        '{"branch": {"_in": "$CURRENT_USER.branch_ids"}}'::jsonb
      ELSE NULL
    END,
    NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('read'), ('create'), ('update'), ('delete')) AS act(action)
  WHERE (pol.name IN ('Area Admin Policy', 'Zone Admin Policy', 'Branch Admin Policy')
         AND act.action IN ('read', 'create', 'update', 'delete'))
     OR (pol.name = 'Department Leader Policy'
         AND act.action IN ('read', 'create', 'update'))
     OR (pol.name = 'Volunteer Policy' AND act.action = 'read')
  ON CONFLICT DO NOTHING;
END $$;
