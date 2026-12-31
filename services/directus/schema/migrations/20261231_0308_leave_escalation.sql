-- 0308: two-stage Pastor leave escalation (Dec 2026).
--
-- Pastor leave requests now escalate: the zonal pastor approves first, then
-- the area approves for pastors. `pending` means awaiting the zonal review;
-- `pending_area` means the zonal pastor approved and the area decision is
-- pending; `approved` / `rejected` are final. The zonal decision is stamped
-- separately from the final area decision (decided_by/decided_at).
--
-- Idempotent. Rollback: rollback/20261231_0308_leave_escalation.down.sql

ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS zonal_decided_by uuid,
  ADD COLUMN IF NOT EXISTS zonal_decided_at timestamptz;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_status_allowed') THEN
    ALTER TABLE leave_requests DROP CONSTRAINT leave_requests_status_allowed;
  END IF;
  ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_allowed
    CHECK (status IN ('pending', 'pending_area', 'approved', 'rejected'));
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_zonal_decision_stamped'
  ) THEN
    ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_zonal_decision_stamped
      CHECK ((zonal_decided_by IS NULL AND zonal_decided_at IS NULL)
          OR (zonal_decided_by IS NOT NULL AND zonal_decided_at IS NOT NULL));
  END IF;
END $$;

COMMENT ON COLUMN leave_requests.zonal_decided_by IS
  'Zonal pastor who completed the first review stage (0308).';
COMMENT ON COLUMN leave_requests.zonal_decided_at IS
  'Timestamp of the zonal review stage decision (0308).';

GRANT INSERT (zonal_decided_by, zonal_decided_at),
      UPDATE (zonal_decided_by, zonal_decided_at)
  ON leave_requests TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'leave_requests', v.field
  FROM (VALUES ('zonal_decided_by'), ('zonal_decided_at')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = 'leave_requests' AND f.field = v.field
  );
END $$;
