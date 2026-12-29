-- 0181: household links + marriage household (Dec 2026).
--
-- household_links records an ADDITIONAL family link (son/daughter or
-- relative) for someone whose primary household is people.household.
-- The portal allows this only when the person is head_of_household or
-- spouse in their own household (child/relative members stay single-
-- household). Links are bare household/person uuids validated by the
-- route, so the older 0020 rollback/re-apply suite can still cycle
-- households without a hidden dependency.
--
-- marriage_cases.household records the household auto-created when a
-- couple reaches the wedding/reported stage, making retries idempotent.
-- Idempotent.

CREATE TABLE IF NOT EXISTS household_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person     uuid NOT NULL,
  household  uuid NOT NULL,
  role       text NOT NULL CHECK (role IN ('child', 'relative')),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT household_links_pair_uidx UNIQUE (person, household)
);

CREATE INDEX IF NOT EXISTS household_links_person_idx ON household_links (person);
CREATE INDEX IF NOT EXISTS household_links_household_idx ON household_links (household);
CREATE INDEX IF NOT EXISTS household_links_status_idx ON household_links (status);

COMMENT ON TABLE household_links IS
  'Additional household links (0181): a head/spouse in their own household may also be child/relative of another household. Child/relative members remain single-household. Route-enforced on top of household_links_role_check / pair unique.';

GRANT SELECT ON household_links TO directus_app;
GRANT INSERT (person, household, role, status, created_by)
  ON household_links TO directus_app;
GRANT UPDATE (role, status, updated_at) ON household_links TO directus_app;
REVOKE ALL ON household_links FROM PUBLIC;

ALTER TABLE marriage_cases ADD COLUMN IF NOT EXISTS household uuid;
GRANT INSERT (household), UPDATE (household)
  ON marriage_cases TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('household_links', 'family_restroom',
    'Additional household links (0181).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('household_links', 'id'), ('household_links', 'person'),
      ('household_links', 'household'), ('household_links', 'role'),
      ('household_links', 'status'), ('household_links', 'created_by'),
      ('household_links', 'created_at'), ('household_links', 'updated_at'),
      ('marriage_cases', 'household')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
