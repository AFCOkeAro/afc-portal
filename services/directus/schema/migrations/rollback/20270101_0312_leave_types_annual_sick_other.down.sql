-- Rollback for 0312: restore the previous leave type vocabulary.
-- Rows already collapsed to 'other' remain valid under the wider CHECK.
ALTER TABLE leave_requests
  DROP CONSTRAINT IF EXISTS leave_requests_type_allowed;

ALTER TABLE leave_requests
  ADD CONSTRAINT leave_requests_type_allowed
  CHECK (leave_type IN ('annual', 'sick', 'compassionate', 'study', 'unpaid', 'other'));
