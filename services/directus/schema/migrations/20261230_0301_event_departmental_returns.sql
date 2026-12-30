-- 0301: departmental returns ledger (Dec 2026).
--
-- Departments that were budgeted and already recorded as expenses can return
-- unspent excess after the event. Those returns are tracked separately from
-- income and retired excess, linked to the same budget category so the
-- category's net spend/budget is offset without inflating income or excess.
-- Idempotent. Rollback: rollback/20261230_0301_event_departmental_returns.down.sql

CREATE TABLE IF NOT EXISTS event_departmental_returns (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event              uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  branch             uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone               uuid REFERENCES zones(id) ON DELETE SET NULL,
  department_label   text NOT NULL CHECK (btrim(department_label) <> ''),
  category_key       text NOT NULL CHECK (btrim(category_key) <> ''),
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  currency           text NOT NULL DEFAULT 'NGN',
  returned_on        date NOT NULL,
  reference          text,
  notes              text,
  transaction_by_name text,
  recorded_by        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  voided_at          timestamptz,
  voided_by          uuid,
  void_reason        text
);

COMMENT ON TABLE event_departmental_returns IS
  'Departmental excess returns after budgeted spend (0301); tracked separately from income and excess retirement and linked to a budget category.';
COMMENT ON COLUMN event_departmental_returns.department_label IS
  'Department that returned the excess (0301).';
COMMENT ON COLUMN event_departmental_returns.category_key IS
  'Budget category whose spend/budget this return nets off (0301).';
COMMENT ON COLUMN event_departmental_returns.voided_at IS
  'When this departmental return was deleted/voided (0301).';

CREATE INDEX IF NOT EXISTS event_departmental_returns_event_idx
  ON event_departmental_returns (event);
CREATE INDEX IF NOT EXISTS event_departmental_returns_category_idx
  ON event_departmental_returns (event, category_key);

GRANT SELECT ON event_departmental_returns TO directus_app;
GRANT INSERT (event, branch, zone, department_label, category_key, amount,
  currency, returned_on, reference, notes, transaction_by_name, recorded_by,
  created_at, updated_at)
  ON event_departmental_returns TO directus_app;
GRANT UPDATE (department_label, category_key, amount, currency, returned_on,
  reference, notes, transaction_by_name, updated_at, voided_at, voided_by,
  void_reason)
  ON event_departmental_returns TO directus_app;

REVOKE ALL ON event_departmental_returns FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
    VALUES (
      'event_departmental_returns', 'undo-2',
      'Departmental excess returns after budgeted spend (0301).',
      false, false, 'all'
    )
    ON CONFLICT (collection) DO NOTHING;
  END IF;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'event_departmental_returns', v.field
    FROM (VALUES
      ('id'), ('event'), ('branch'), ('zone'), ('department_label'),
      ('category_key'), ('amount'), ('currency'), ('returned_on'),
      ('reference'), ('notes'), ('transaction_by_name'), ('recorded_by'),
      ('created_at'), ('updated_at'), ('voided_at'), ('voided_by'),
      ('void_reason')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields df
      WHERE df.collection = 'event_departmental_returns' AND df.field = v.field
    );
  END IF;

  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    INSERT INTO directus_permissions
      (policy, collection, action, permissions, fields)
    SELECT policy, 'event_departmental_returns', action, permissions, fields
    FROM directus_permissions
    WHERE collection = 'event_expenses'
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
