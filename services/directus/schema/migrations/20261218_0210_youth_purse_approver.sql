-- 0210: Youth Purse outflow approver person (Dec 2026).
-- Outflows record the linked person (an active Youth Leader or Youth Head)
-- who must sign in and approve before the Youth Secretary or an administrator
-- can disburse the funds.

ALTER TABLE youth_purse_transactions
  ADD COLUMN IF NOT EXISTS approver_person uuid REFERENCES people(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS youth_purse_transactions_approver_idx
  ON youth_purse_transactions (approver_person);

COMMENT ON COLUMN youth_purse_transactions.approver_person IS
  'Linked person (active Youth Leader or Youth Head) who must sign in and approve this entry (0210).';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'youth_purse_transactions', 'approver_person'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'youth_purse_transactions' AND field = 'approver_person'
  );
END $$;
