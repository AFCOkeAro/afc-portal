-- 0284: role-module scope kinds (outreach/treasurer/usher), structured
-- salvation/sanctification/Holy Ghost/water-baptism date-or-year fields,
-- bank account opening balances, and single-occurrence reminder time moves.

ALTER TABLE position_module_access DROP CONSTRAINT IF EXISTS position_module_access_scope_kind_check;
ALTER TABLE position_module_access
  ADD CONSTRAINT position_module_access_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group','outreach','treasurer','usher'));
ALTER TABLE position_module_roles DROP CONSTRAINT IF EXISTS position_module_roles_scope_kind_check;
ALTER TABLE position_module_roles
  ADD CONSTRAINT position_module_roles_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group','outreach','treasurer','usher'));

ALTER TABLE people ADD COLUMN IF NOT EXISTS salvation_when text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS sanctification_when text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS holy_ghost_baptism_when text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS water_baptism_when text;
UPDATE people
   SET water_baptism_when = to_char(water_baptism_date, 'YYYY-MM-DD')
 WHERE water_baptism_date IS NOT NULL AND water_baptism_when IS NULL;

ALTER TABLE finance_bank_accounts
  ADD COLUMN IF NOT EXISTS opening_balance numeric(14,2) NOT NULL DEFAULT 0
  CHECK (opening_balance >= 0);
ALTER TABLE calendar_reminder_exceptions
  ADD COLUMN IF NOT EXISTS moved_time text;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT (salvation_when, sanctification_when, holy_ghost_baptism_when,
      water_baptism_when),
      INSERT (salvation_when, sanctification_when, holy_ghost_baptism_when,
      water_baptism_when),
      UPDATE (salvation_when, sanctification_when, holy_ghost_baptism_when,
      water_baptism_when)
      ON people TO directus_app;
    IF to_regclass('public.calendar_reminder_exceptions') IS NOT NULL THEN
      GRANT SELECT, INSERT (moved_time), UPDATE (moved_time)
        ON calendar_reminder_exceptions TO directus_app;
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN RETURN; END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'people', v.field FROM (VALUES
    ('salvation_when'),('sanctification_when'),('holy_ghost_baptism_when'),('water_baptism_when')
  ) AS v(field)
  WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection='people' AND f.field=v.field);
  INSERT INTO directus_fields (collection, field)
  SELECT 'finance_bank_accounts', 'opening_balance'
  WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection='finance_bank_accounts' AND f.field='opening_balance');
  INSERT INTO directus_fields (collection, field)
  SELECT 'calendar_reminder_exceptions', 'moved_time'
  WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection='calendar_reminder_exceptions' AND f.field='moved_time');
END $$;
