-- 0304: ministry positional roles (pastors and secretaries) for the Reports
-- module. Widens the two position-module scope checks so Admin -> Role modules
-- can configure report access for branch/zone/area pastors and secretaries.

ALTER TABLE position_module_access DROP CONSTRAINT IF EXISTS position_module_access_scope_kind_check;
ALTER TABLE position_module_access
  ADD CONSTRAINT position_module_access_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group','outreach','treasurer','usher','ministry'));

ALTER TABLE position_module_roles DROP CONSTRAINT IF EXISTS position_module_roles_scope_kind_check;
ALTER TABLE position_module_roles
  ADD CONSTRAINT position_module_roles_scope_kind_check
  CHECK (scope_kind IN ('youth','department','group','outreach','treasurer','usher','ministry'));
