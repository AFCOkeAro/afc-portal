-- Rollback for 0243: restore area-scoped Groups 1-3 and clear the
-- phone-matched pastor backfill that this migration filled.
UPDATE departments d
SET branch = NULL,
    zone = NULL
WHERE d.department_type = 'group'
  AND d.code IN (
    'LAG-NORTH-GROUP-1',
    'LAG-NORTH-GROUP-2',
    'LAG-NORTH-GROUP-3'
  );

UPDATE branches b
SET pastor = NULL,
    pastor_acting = false
FROM people p
WHERE b.pastor = p.id
  AND b.status = 'active'
  AND p.branch::text = b.id::text
  AND p.status = 'active'
  AND p.worker_roles IS NOT NULL
  AND p.worker_roles::text ILIKE '%Pastor%'
  AND length(regexp_replace(coalesce(b.phone, ''), '\D', '', 'g')) >= 10
  AND right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10)
      = right(regexp_replace(coalesce(b.phone, ''), '\D', '', 'g'), 10);
