-- 0238: configurable Branch / Zone / Area leadership roles.
--
-- 0146 shipped the leadership registry with one seeded office (welfare).
-- The board now wants the other offices listed alongside the branch pastor /
-- zonal pastor / area overseer, assignable at branch, zone and area level:
-- Elementary Superintendent, AVS/Outreach Head, Youth Leader, Usher, WCS,
-- Welfare, Music, Security, Sanitation, Treasurer, Secretary, plus any roles
-- the area team adds later.
--
--   leadership_positions    add sort_order + is_active so roles are ordered
--                           and can be retired without losing history
--   leadership_appointments add acting so a temporary holder is visible
--
-- Seed the named roles (Welfare already exists from 0146) and register the
-- Directus metadata/grants. Idempotent throughout.

ALTER TABLE leadership_positions
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

ALTER TABLE leadership_appointments
  ADD COLUMN IF NOT EXISTS acting boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN leadership_positions.sort_order IS
  'Order in the leadership roles list (lower first).';
COMMENT ON COLUMN leadership_positions.is_active IS
  'Inactive roles remain on historical appointments but are hidden from assignment.';
COMMENT ON COLUMN leadership_appointments.acting IS
  'True when the person is acting in this office temporarily.';

INSERT INTO leadership_positions (key, name, notes, sort_order)
VALUES
  ('elementary_superintendent', 'Elementary Superintendent', 'Elementary superintendent at branch, zone or area level.', 10),
  ('avs_outreach_head', 'AVS/Outreach Head', 'AVS / outreach head at branch, zone or area level.', 20),
  ('youth_leader', 'Youth Leader', 'Chosen from the Youth Officials register for the same scope.', 30),
  ('usher', 'Usher', 'Usher leadership at branch, zone or area level.', 40),
  ('wcs', 'WCS', 'WCS leadership at branch, zone or area level.', 50),
  ('music', 'Music', 'Music leadership at branch, zone or area level.', 70),
  ('security', 'Security', 'Security leadership at branch, zone or area level.', 80),
  ('sanitation', 'Sanitation', 'Sanitation leadership at branch, zone or area level.', 90),
  ('treasurer', 'Treasurer', 'Treasurer at branch, zone or area level.', 100),
  ('secretary', 'Secretary', 'Secretary at branch, zone or area level.', 110)
ON CONFLICT (key) DO NOTHING;

UPDATE leadership_positions
   SET sort_order = 60
 WHERE key = 'welfare' AND sort_order = 0;

CREATE INDEX IF NOT EXISTS leadership_appointments_scope_idx
  ON leadership_appointments (scope_type, branch, zone, area)
  WHERE status = 'current';

-- Directus app role: registry rows are written through the portal. Column
-- grants mirror 0146 and add the new fields.
GRANT SELECT ON leadership_positions TO directus_app;
GRANT INSERT (key, name, notes, sort_order, is_active),
      UPDATE (key, name, notes, sort_order, is_active)
  ON leadership_positions TO directus_app;

GRANT SELECT ON leadership_appointments TO directus_app;
GRANT INSERT (person, position, scope_type, branch, zone, area, status,
              started_at, created_by, notes, acting),
      UPDATE (status, ended_at, updated_at, notes, acting)
  ON leadership_appointments TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'directus_fields'
          AND column_name = 'interface'
     ) THEN
    RAISE NOTICE 'Skipping 20261220_0238 Directus metadata: directus_fields full shape not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'leadership_positions' AND field = 'sort_order'
  ) THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('leadership_positions', 'sort_order', 'input', '{}'::jsonb, false, false, 20, 'half', 'Order in leadership lists.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'leadership_positions' AND field = 'is_active'
  ) THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('leadership_positions', 'is_active', 'boolean', '{}'::jsonb, false, false, 21, 'half', 'Hide retired roles from assignment.');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'leadership_appointments' AND field = 'acting'
  ) THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('leadership_appointments', 'acting', 'boolean', '{}'::jsonb, false, false, 25, 'half', 'Acting appointment.');
  END IF;
END $$;

-- Area Admin can configure the role list (the role matrix now plans CRU on
-- leadership_positions for area_admin). Appointments already have scoped
-- create/update rows for Area/Zone/Branch Admin from 0146.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL
     OR (
       SELECT count(*) FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'directus_permissions'
          AND column_name IN (
            'policy', 'collection', 'action', 'permissions',
            'validation', 'presets', 'fields'
          )
     ) < 7
     OR NOT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'directus_policies'
          AND column_name = 'name'
     ) THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT pol.id, 'leadership_positions', act.action, NULL, NULL, NULL, '*'
  FROM directus_policies pol
  CROSS JOIN (VALUES ('create'), ('update')) AS act(action)
  WHERE pol.name = 'Area Admin Policy'
    AND NOT EXISTS (
      SELECT 1 FROM directus_permissions pe
      WHERE pe.policy = pol.id
        AND pe.collection = 'leadership_positions'
        AND pe.action = act.action
    );
END $$;
