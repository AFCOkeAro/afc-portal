DROP TABLE IF EXISTS finance_branch_settings;
DROP TABLE IF EXISTS finance_transfers;
DROP TABLE IF EXISTS finance_expenses;
DROP TABLE IF EXISTS finance_inflows;

ALTER TABLE finance_weekly_remittances
  DROP COLUMN IF EXISTS approved_at;
ALTER TABLE finance_weekly_remittances
  DROP COLUMN IF EXISTS approved_by;
ALTER TABLE finance_weekly_remittances
  DROP COLUMN IF EXISTS late_reason;
ALTER TABLE finance_weekly_remittances
  DROP CONSTRAINT IF EXISTS finance_weekly_remittances_approval_status_check;
ALTER TABLE finance_weekly_remittances
  DROP COLUMN IF EXISTS approval_status;
ALTER TABLE finance_weekly_remittances
  DROP COLUMN IF EXISTS late_approval_required;
ALTER TABLE finance_weekly_remittances
  DROP COLUMN IF EXISTS no_entry;

DELETE FROM finance_accounts WHERE scope_level = 'branch' AND name IN ('Bank withdrawal', 'Cash Lodgements');
DO $$ BEGIN
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection IN ('finance_inflows','finance_expenses','finance_transfers','finance_branch_settings');
    IF to_regclass('public.directus_fields') IS NOT NULL THEN
      DELETE FROM directus_fields WHERE collection IN ('finance_inflows','finance_expenses','finance_transfers','finance_branch_settings');
      DELETE FROM directus_fields WHERE collection = 'finance_weekly_remittances' AND field IN ('no_entry','late_approval_required','approval_status','late_reason','approved_by','approved_at');
    END IF;
  END IF;
END $$;
