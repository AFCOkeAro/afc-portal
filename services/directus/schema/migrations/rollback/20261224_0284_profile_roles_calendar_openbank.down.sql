ALTER TABLE position_module_access DROP CONSTRAINT IF EXISTS position_module_access_scope_kind_check;
ALTER TABLE position_module_access
  ADD CONSTRAINT position_module_access_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group'));
ALTER TABLE position_module_roles DROP CONSTRAINT IF EXISTS position_module_roles_scope_kind_check;
ALTER TABLE position_module_roles
  ADD CONSTRAINT position_module_roles_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group'));

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection='people'
      AND field IN ('salvation_when','sanctification_when','holy_ghost_baptism_when','water_baptism_when');
    DELETE FROM directus_fields WHERE collection='finance_bank_accounts' AND field='opening_balance';
    DELETE FROM directus_fields WHERE collection='calendar_reminder_exceptions' AND field='moved_time';
  END IF;
END $$;
ALTER TABLE calendar_reminder_exceptions DROP COLUMN IF EXISTS moved_time;
ALTER TABLE finance_bank_accounts DROP COLUMN IF EXISTS opening_balance;
ALTER TABLE people DROP COLUMN IF EXISTS water_baptism_when;
ALTER TABLE people DROP COLUMN IF EXISTS holy_ghost_baptism_when;
ALTER TABLE people DROP COLUMN IF EXISTS sanctification_when;
ALTER TABLE people DROP COLUMN IF EXISTS salvation_when;
