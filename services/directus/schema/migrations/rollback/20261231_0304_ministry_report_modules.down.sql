DELETE FROM position_module_access WHERE scope_kind = 'ministry';
DELETE FROM position_module_roles WHERE scope_kind = 'ministry';
ALTER TABLE position_module_access DROP CONSTRAINT IF EXISTS position_module_access_scope_kind_check;
ALTER TABLE position_module_access
  ADD CONSTRAINT position_module_access_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group','outreach','treasurer','usher'));
ALTER TABLE position_module_roles DROP CONSTRAINT IF EXISTS position_module_roles_scope_kind_check;
ALTER TABLE position_module_roles
  ADD CONSTRAINT position_module_roles_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group','outreach','treasurer','usher'));
