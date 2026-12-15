-- 0170: event fund allocations (imprest to a team leader).
--
-- Board Dec 2026: the youth group (or any source) releases a block of
-- funds to a named team leader, who then spends it in batches. Each
-- release is an event_fund_allocations row (holder, source, amount,
-- purpose, date); each expense MAY draw against one allocation via
-- event_expenses.allocation_id, and the route refuses a draw beyond
-- the allocation's remaining balance. Allocations are not a second
-- income ledger: the money already arrived via event_income (0169) —
-- an allocation earmarks part of a source for one holder. No balance
-- is enforced against income here (a leader can be floated ahead of a
-- pledged source by operator decision); the enforced invariant is
-- per-allocation: drawn <= allocated. Append-only like the other
-- ledgers; permissions mirror event_income. Idempotent.
--
-- DEPLOY NOTE: restart Directus after applying (new collection).

CREATE TABLE IF NOT EXISTS event_fund_allocations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event          uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  branch         uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone           uuid REFERENCES zones(id) ON DELETE SET NULL,
  holder_person  uuid REFERENCES people(id) ON DELETE SET NULL,
  holder_label   text NOT NULL CHECK (btrim(holder_label) <> ''),
  source         text NOT NULL
                   CHECK (source IN (
                     'parent_church', 'youth_group', 'individual',
                     'offering', 'registration_fees', 'other'
                   )),
  source_other_label text,
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  currency       text NOT NULL DEFAULT 'NGN',
  purpose        text NOT NULL CHECK (btrim(purpose) <> ''),
  allocated_on   date NOT NULL,
  reference      text,
  notes          text,
  recorded_by    uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_allocations_other_label
    CHECK ((source = 'other'
              AND source_other_label IS NOT NULL
              AND btrim(source_other_label) <> '')
           OR (source <> 'other' AND source_other_label IS NULL))
);
COMMENT ON TABLE event_fund_allocations IS
  'Block of funds released to a named leader for batch spending (0170). Expenses draw against it via event_expenses.allocation_id; drawn cannot exceed allocated.';

CREATE INDEX IF NOT EXISTS event_fund_allocations_event_idx
  ON event_fund_allocations (event);
CREATE INDEX IF NOT EXISTS event_fund_allocations_holder_idx
  ON event_fund_allocations (holder_person) WHERE holder_person IS NOT NULL;

ALTER TABLE event_expenses
  ADD COLUMN IF NOT EXISTS allocation_id uuid
    REFERENCES event_fund_allocations(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS event_expenses_allocation_idx
  ON event_expenses (allocation_id) WHERE allocation_id IS NOT NULL;
COMMENT ON COLUMN event_expenses.allocation_id IS
  'Fund allocation this spend draws against (0170); null = general spend.';

GRANT SELECT ON event_fund_allocations TO directus_app;
GRANT INSERT (event, branch, zone, holder_person, holder_label, source,
              source_other_label, amount, currency, purpose, allocated_on,
              reference, notes, recorded_by),
       UPDATE (holder_person, holder_label, source, source_other_label,
               amount, currency, purpose, allocated_on, reference, notes,
               updated_at)
  ON event_fund_allocations TO directus_app;
GRANT SELECT (allocation_id), INSERT (allocation_id), UPDATE (allocation_id)
  ON event_expenses TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_fund_allocations', 'hand', 'Funds released to a team leader for batch spending (0170).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES
      ('event_fund_allocations', 'id'), ('event_fund_allocations', 'event'),
      ('event_fund_allocations', 'branch'), ('event_fund_allocations', 'zone'),
      ('event_fund_allocations', 'holder_person'), ('event_fund_allocations', 'holder_label'),
      ('event_fund_allocations', 'source'), ('event_fund_allocations', 'source_other_label'),
      ('event_fund_allocations', 'amount'), ('event_fund_allocations', 'currency'),
      ('event_fund_allocations', 'purpose'), ('event_fund_allocations', 'allocated_on'),
      ('event_fund_allocations', 'reference'), ('event_fund_allocations', 'notes'),
      ('event_fund_allocations', 'recorded_by'), ('event_fund_allocations', 'created_at'),
      ('event_fund_allocations', 'updated_at'),
      ('event_expenses', 'allocation_id')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT policy, 'event_fund_allocations', action, permissions, validation, presets, fields
  FROM directus_permissions WHERE collection = 'event_expenses'
  ON CONFLICT DO NOTHING;
END $$;
