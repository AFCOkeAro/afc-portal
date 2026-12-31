-- 0312: leave types are Annual, Sick, Other (Jan 2027).
--
-- Collapse the retired values into Other before tightening the CHECK so the
-- existing leave register stays valid. Idempotent.
-- Rollback: rollback/20270101_0312_leave_types_annual_sick_other.down.sql

UPDATE leave_requests
SET leave_type = 'other'
WHERE leave_type NOT IN ('annual', 'sick', 'other');

ALTER TABLE leave_requests
  DROP CONSTRAINT IF EXISTS leave_requests_type_allowed;

ALTER TABLE leave_requests
  ADD CONSTRAINT leave_requests_type_allowed
  CHECK (leave_type IN ('annual', 'sick', 'other'));
