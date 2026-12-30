-- 0299: add Departmental return as an event finance source (Dec 2026).
--
-- Sponsoring departments can return unspent floats to an event; record those
-- returns as income (and optionally as an expense funding source) instead of
-- retiring them as excess. Widens the shared funding-source vocabulary on
-- both ledgers. Idempotent. Rollback:
-- rollback/20261230_0299_event_departmental_return_source.down.sql

ALTER TABLE event_expenses DROP CONSTRAINT IF EXISTS event_expenses_funding_source_check;
ALTER TABLE event_expenses ADD CONSTRAINT event_expenses_funding_source_check
  CHECK (funding_source IN (
    'parent_church', 'youth_group', 'individual', 'offering',
    'registration_fees', 'departmental_return', 'other'
  ));

ALTER TABLE event_income DROP CONSTRAINT IF EXISTS event_income_source_check;
ALTER TABLE event_income ADD CONSTRAINT event_income_source_check
  CHECK (source IN (
    'parent_church', 'youth_group', 'individual', 'offering',
    'registration_fees', 'departmental_return', 'other'
  ));

COMMENT ON COLUMN event_expenses.funding_source IS
  'Where the spend came from, including Departmental return (0299).';
COMMENT ON COLUMN event_income.source IS
  'Where the income came from, including Departmental return (0299).';
