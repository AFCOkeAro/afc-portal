-- Rollback 0252: custom positional roles.
-- Keep the role validator trigger installed but replace its function with the
-- built-in-only check first (it no longer reads position_module_roles), then
-- restore the original CHECK constraint. This avoids disarming the control
-- while dropping the custom-role table.
CREATE OR REPLACE FUNCTION youth_officers_validate_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = ANY (ARRAY[
    'youth_head', 'youth_leader', 'secretary',
    'care_empowerment', 'outreach', 'youth_usher'
  ]) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'unknown youth officer role %', NEW.role
    USING ERRCODE = '23514';
END;
$$;

DROP TABLE IF EXISTS position_module_roles;

ALTER TABLE youth_officers DROP CONSTRAINT IF EXISTS youth_officers_role_check;
ALTER TABLE youth_officers
  ADD CONSTRAINT youth_officers_role_check
  CHECK (role IN ('youth_head', 'youth_leader', 'secretary',
                  'care_empowerment', 'outreach', 'youth_usher'));
