-- Rollback 0252: custom positional roles.
DROP TRIGGER IF EXISTS youth_officers_role_catalog_check ON youth_officers;
DROP FUNCTION IF EXISTS youth_officers_validate_role();
DROP TABLE IF EXISTS position_module_roles;

ALTER TABLE youth_officers DROP CONSTRAINT IF EXISTS youth_officers_role_check;
ALTER TABLE youth_officers
  ADD CONSTRAINT youth_officers_role_check
  CHECK (role IN ('youth_head', 'youth_leader', 'secretary',
                  'care_empowerment', 'outreach', 'youth_usher'));
