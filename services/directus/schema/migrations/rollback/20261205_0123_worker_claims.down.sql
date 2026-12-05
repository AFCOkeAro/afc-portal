-- Reversing 0123 drops the worker-claims register. Claims are append-only
-- review history, so the rollback refuses while any claim row exists — a
-- reviewer decision must never vanish silently. Delete or archive claims
-- first (out of band, with board sign-off), then re-run.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM worker_claims) THEN
    RAISE EXCEPTION 'Refusing to roll back 0123: worker_claims still holds % row(s).', (SELECT count(*) FROM worker_claims);
  END IF;
  DROP TABLE IF EXISTS worker_claims;
END
$$;
