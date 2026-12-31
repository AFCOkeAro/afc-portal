ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_status_allowed;
UPDATE leave_requests SET status = 'pending' WHERE status = 'pending_area';
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_allowed
  CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE leave_requests DROP COLUMN IF EXISTS zonal_decided_by;
ALTER TABLE leave_requests DROP COLUMN IF EXISTS zonal_decided_at;
