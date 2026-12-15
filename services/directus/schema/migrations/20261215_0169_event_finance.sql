-- 0169: event income + excess retirement ledgers (Dec 2026 board).
--
-- Event expenses recorded where spend came from (funding_source, 0138)
-- but money IN was never recorded anywhere, so no source balance, no
-- event surplus and no retirement of an excess could ever be shown.
-- This migration adds the two missing append-only ledgers beside
-- event_expenses (0044 posture: corrections are new rows, no DELETE):
--
--   event_income      money received for the event, by source.
--   event_settlements excess retired back (amount returned, to whom,
--                     when) after the spend. Outstanding excess =
--                     income - expenses - settlements (portal-computed).
--
-- Sources unify both sides: funding_source check widens from the 0138
-- three (parent_church, youth_group, individual) to also allow
-- offering, registration_fees and other, so an income source and the
-- expenses it funded share one vocabulary and per-source balances fold
-- directly. 'other' requires a label on both ledgers (0044 pairing
-- precedent); settlements additionally require a destination label
-- (the account/office the excess went back to).
--
-- Scope denorm (branch/zone) mirrors event_expenses: route-stamped
-- from the parent event, SET NULL backstop on branch/zone delete.
-- Directus metadata + permissions mirror event_expenses (copied rows)
-- so the registers are readable under the same policies. Idempotent.
--
-- DEPLOY NOTE (Dec 14 lesson): applying this file on a running prod
-- Directus requires restarting afc-production-directus-1 afterwards so
-- the new collections/fields enter its permission structures.

DO $$
BEGIN
  IF to_regclass('public.event_expenses') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE event_expenses DROP CONSTRAINT IF EXISTS event_expenses_funding_source_check;
  ALTER TABLE event_expenses ADD CONSTRAINT event_expenses_funding_source_check
    CHECK (funding_source IN (
      'parent_church', 'youth_group', 'individual',
      'offering', 'registration_fees', 'other'
    ));
END $$;

CREATE TABLE IF NOT EXISTS event_income (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event              uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  branch             uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone               uuid REFERENCES zones(id) ON DELETE SET NULL,
  source             text NOT NULL
                       CHECK (source IN (
                         'parent_church', 'youth_group', 'individual',
                         'offering', 'registration_fees', 'other'
                       )),
  source_other_label text,
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  currency           text NOT NULL DEFAULT 'NGN',
  received_on        date NOT NULL,
  reference          text,
  notes              text,
  recorded_by        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_income_other_label
    CHECK ((source = 'other'
              AND source_other_label IS NOT NULL
              AND btrim(source_other_label) <> '')
           OR (source <> 'other' AND source_other_label IS NULL))
);
COMMENT ON TABLE event_income IS
  'Money received for an event, by source (0169). Append-only; per-source balances fold against event_expenses.funding_source.';

CREATE TABLE IF NOT EXISTS event_settlements (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event              uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  branch             uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone               uuid REFERENCES zones(id) ON DELETE SET NULL,
  retired_to         text NOT NULL
                       CHECK (retired_to IN (
                         'parent_church', 'youth_group', 'individual', 'other'
                       )),
  retired_to_label   text NOT NULL CHECK (btrim(retired_to_label) <> ''),
  amount             numeric(12,2) NOT NULL CHECK (amount > 0),
  currency           text NOT NULL DEFAULT 'NGN',
  retired_on         date NOT NULL,
  reference          text,
  notes              text,
  recorded_by        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE event_settlements IS
  'Excess funds retired back after an event (0169): amount, destination and date. Outstanding excess = income - expenses - settlements.';

CREATE INDEX IF NOT EXISTS event_income_event_idx ON event_income (event);
CREATE INDEX IF NOT EXISTS event_income_received_on_idx ON event_income (received_on);
CREATE INDEX IF NOT EXISTS event_income_source_idx ON event_income (source);
CREATE INDEX IF NOT EXISTS event_settlements_event_idx ON event_settlements (event);
CREATE INDEX IF NOT EXISTS event_settlements_retired_on_idx ON event_settlements (retired_on);

GRANT SELECT ON event_income, event_settlements TO directus_app;
GRANT INSERT (event, branch, zone, source, source_other_label, amount, currency,
              received_on, reference, notes, recorded_by),
       UPDATE (source, source_other_label, amount, currency, received_on,
               reference, notes, updated_at)
  ON event_income TO directus_app;
GRANT INSERT (event, branch, zone, retired_to, retired_to_label, amount, currency,
              retired_on, reference, notes, recorded_by),
       UPDATE (retired_to, retired_to_label, amount, currency, retired_on,
               reference, notes, updated_at)
  ON event_settlements TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('event_income', 'hand-coins',
     'Money received for an event, by source (0169).', false, false, 'all'),
    ('event_settlements', 'undo-2',
     'Excess funds retired back after an event (0169).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES
      ('event_income', 'id'), ('event_income', 'event'), ('event_income', 'branch'),
      ('event_income', 'zone'), ('event_income', 'source'),
      ('event_income', 'source_other_label'), ('event_income', 'amount'),
      ('event_income', 'currency'), ('event_income', 'received_on'),
      ('event_income', 'reference'), ('event_income', 'notes'),
      ('event_income', 'recorded_by'), ('event_income', 'created_at'),
      ('event_income', 'updated_at'),
      ('event_settlements', 'id'), ('event_settlements', 'event'),
      ('event_settlements', 'branch'), ('event_settlements', 'zone'),
      ('event_settlements', 'retired_to'), ('event_settlements', 'retired_to_label'),
      ('event_settlements', 'amount'), ('event_settlements', 'currency'),
      ('event_settlements', 'retired_on'), ('event_settlements', 'reference'),
      ('event_settlements', 'notes'), ('event_settlements', 'recorded_by'),
      ('event_settlements', 'created_at'), ('event_settlements', 'updated_at')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- Permissions mirror event_expenses (same finance roles, same actions).
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT policy, 'event_income', action, permissions, validation, presets, fields
  FROM directus_permissions WHERE collection = 'event_expenses'
  ON CONFLICT DO NOTHING;
  INSERT INTO directus_permissions (policy, collection, action, permissions, validation, presets, fields)
  SELECT policy, 'event_settlements', action, permissions, validation, presets, fields
  FROM directus_permissions WHERE collection = 'event_expenses'
  ON CONFLICT DO NOTHING;
END $$;
