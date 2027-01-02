-- Guarded rollback for 0319: refuse while person-filed rows have no requester_user.
DO $$
BEGIN
  IF to_regclass('public.leave_requests') IS NOT NULL
     AND EXISTS (SELECT 1 FROM leave_requests WHERE requester_user IS NULL) THEN
    RAISE EXCEPTION 'refusing to roll back 0319: leave requests exist without requester_user';
  END IF;
END $$;

ALTER TABLE leave_requests
  ALTER COLUMN requester_user SET NOT NULL;
