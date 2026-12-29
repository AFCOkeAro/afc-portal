-- Rollback 0245: remove generated per-branch ministry departments.
-- Area-wide parent units and their direct memberships are left untouched.
DELETE FROM departments child
USING departments parent
WHERE child.parent_department = parent.id
  AND child.branch IS NOT NULL
  AND parent.branch IS NULL
  AND parent.zone IS NULL
  AND parent.code IN (
    'USHERS',
    'TEACHERS',
    'AVS',
    'MINISTERS',
    'CHORISTERS',
    'PASTORS',
    'ALTAR_WORKERS'
  )
  AND child.code LIKE parent.code || '-%';
