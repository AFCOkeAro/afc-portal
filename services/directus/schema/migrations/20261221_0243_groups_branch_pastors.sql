-- 0243: branch-based Groups 1-4 and branch pastor backfill (board Dec 2026).
--
-- Groups are branch-based: move Groups 1-4 to Oke Aro Branch, carrying the
-- branch's area denormalisation and clearing any zone placement so the
-- leadership coverage cannot show a group on another branch in the area.
UPDATE departments d
SET branch = b.id,
    zone = NULL,
    area = b.area
FROM branches b
WHERE b.code = 'OKE-ARO'
  AND d.department_type = 'group'
  AND (
    d.code IN (
      'LAG-NORTH-GROUP-1',
      'LAG-NORTH-GROUP-2',
      'LAG-NORTH-GROUP-3',
      'LAG-NORTH-GROUP-4'
    )
    OR d.name IN ('Group 1', 'Group 2', 'Group 3', 'Group 4')
  );

UPDATE people_departments pd
SET branch = d.branch,
    zone = NULL
FROM departments d
WHERE pd.departments = d.id
  AND d.department_type = 'group'
  AND d.branch IS NOT NULL;

-- The branch directory phone resolves to exactly one active person with a
-- Pastor worker role in that same branch for the branches that had no pastor
-- link yet. Backfill those pointers so profile leadership and reminder
-- audiences read the same configured branch pastor. Ambiguous matches are
-- left untouched.
WITH phone_matches AS (
  SELECT
    b.id AS branch_id,
    min(p.id::text)::uuid AS person_id,
    count(DISTINCT p.id) AS match_count
  FROM branches b
  JOIN people p
    ON p.branch::text = b.id::text
   AND p.status = 'active'
   AND p.worker_roles IS NOT NULL
   AND p.worker_roles::text ILIKE '%Pastor%'
   AND length(regexp_replace(coalesce(b.phone, ''), '\D', '', 'g')) >= 10
   AND right(regexp_replace(coalesce(p.phone, ''), '\D', '', 'g'), 10)
       = right(regexp_replace(coalesce(b.phone, ''), '\D', '', 'g'), 10)
  WHERE b.status = 'active'
    AND b.pastor IS NULL
  GROUP BY b.id
  HAVING count(DISTINCT p.id) = 1
)
UPDATE branches b
SET pastor = pm.person_id,
    pastor_acting = false
FROM phone_matches pm
WHERE b.id = pm.branch_id
  AND pm.match_count = 1;
