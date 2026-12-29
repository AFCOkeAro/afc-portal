-- 0236: acting flags for the four configured leadership links.
--
-- Area Overseer, Zonal Pastor, Branch Pastor and Department/Group Leader are
-- stored as the existing people pointers on areas/zones/branches/departments.
-- The acting flag records when the holder is standing in temporarily (for
-- example an acting branch pastor) without changing the pointer or grant.
-- Idempotent.

ALTER TABLE areas ADD COLUMN IF NOT EXISTS overseer_acting boolean NOT NULL DEFAULT false;
ALTER TABLE zones ADD COLUMN IF NOT EXISTS leader_acting boolean NOT NULL DEFAULT false;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS pastor_acting boolean NOT NULL DEFAULT false;
ALTER TABLE departments ADD COLUMN IF NOT EXISTS leader_acting boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN areas.overseer_acting IS
  'True when the linked Area Overseer is acting in the office.';
COMMENT ON COLUMN zones.leader_acting IS
  'True when the linked Zonal Pastor/Leader is acting in the office.';
COMMENT ON COLUMN branches.pastor_acting IS
  'True when the linked Branch Pastor is acting in the office.';
COMMENT ON COLUMN departments.leader_acting IS
  'True when the linked Department/Group Leader is acting in the office.';

GRANT SELECT (overseer_acting), INSERT (overseer_acting), UPDATE (overseer_acting)
  ON areas TO directus_app;
GRANT SELECT (leader_acting), INSERT (leader_acting), UPDATE (leader_acting)
  ON zones TO directus_app;
GRANT SELECT (pastor_acting), INSERT (pastor_acting), UPDATE (pastor_acting)
  ON branches TO directus_app;
GRANT SELECT (leader_acting), INSERT (leader_acting), UPDATE (leader_acting)
  ON departments TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261220_0236 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'areas' AND field = 'overseer_acting') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('areas', 'overseer_acting', 'boolean', '{}'::jsonb, false, false, 31, 'half', 'Acting Area Overseer.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'zones' AND field = 'leader_acting') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('zones', 'leader_acting', 'boolean', '{}'::jsonb, false, false, 31, 'half', 'Acting Zonal Pastor/Leader.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'branches' AND field = 'pastor_acting') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('branches', 'pastor_acting', 'boolean', '{}'::jsonb, false, false, 31, 'half', 'Acting Branch Pastor.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'departments' AND field = 'leader_acting') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('departments', 'leader_acting', 'boolean', '{}'::jsonb, false, false, 31, 'half', 'Acting Department/Group Leader.');
  END IF;
END $$;
