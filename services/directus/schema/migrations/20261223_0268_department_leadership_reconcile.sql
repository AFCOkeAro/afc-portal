-- 0268: department leadership + branch/zone reconciliation (batch 75).
--
-- 1. Branch pastors double as leaders of the branch Minister unit (and the
--    branch Pastor unit); zone leaders lead any zone Minister unit; the area
--    overseer leads the area-wide Minister and Pastor units.
-- 2. Area-level department leaders reflect into their home branch's matching
--    unit (Abiodun Akande: area Usher leader -> Oke Aro Usher leader) and
--    area-level memberships carry the member's home branch/zone denorm.
-- 3. The area Pastor unit holds one member per branch — the branch pastor.
-- 4. Branch child membership mirrors each area ministry unit, so every branch
--    count sums exactly to its area total in the department tree.
--
-- Idempotent: safe to rerun.

DO $$
DECLARE
  r RECORD;
  v_child uuid;
  v_branch uuid;
  v_zone uuid;
BEGIN
  -- 1a. Branch Minister/Pastor units follow the branch pastor.
  FOR r IN
    SELECT d.id AS dept_id, b.id AS branch_id, b.zone AS zone_id, b.pastor
    FROM departments d
    JOIN branches b ON b.id = d.branch
    WHERE d.status = 'active'
      AND d.branch IS NOT NULL
      AND (d.code LIKE 'MINISTERS-%' OR d.code LIKE 'PASTORS-%')
      AND b.pastor IS NOT NULL
  LOOP
    UPDATE departments
       SET leader_person = r.pastor, updated_at = now()
     WHERE id = r.dept_id;
    UPDATE people_departments
       SET role = 'member'
     WHERE departments = r.dept_id
       AND status = 'active'
       AND role = 'leader'
       AND people <> r.pastor;
    INSERT INTO people_departments (people, departments, role, joined_at, status, branch, zone)
    VALUES (r.pastor, r.dept_id, 'leader', CURRENT_DATE, 'active', r.branch_id, r.zone_id)
    ON CONFLICT (people, departments) DO UPDATE
      SET status = 'active', role = 'leader',
          branch = EXCLUDED.branch, zone = EXCLUDED.zone;
  END LOOP;

  -- 1b. Zone-level Minister/Pastor units follow the zone leader.
  FOR r IN
    SELECT d.id AS dept_id, z.id AS zone_id, z.leader
    FROM departments d
    JOIN zones z ON z.id = d.zone
    WHERE d.status = 'active'
      AND d.branch IS NULL
      AND d.zone IS NOT NULL
      AND (d.code LIKE 'MINISTERS%' OR d.code LIKE 'PASTORS%')
      AND z.leader IS NOT NULL
  LOOP
    UPDATE departments
       SET leader_person = r.leader, updated_at = now()
     WHERE id = r.dept_id;
    UPDATE people_departments
       SET role = 'member'
     WHERE departments = r.dept_id
       AND status = 'active'
       AND role = 'leader'
       AND people <> r.leader;
    INSERT INTO people_departments (people, departments, role, joined_at, status, branch, zone)
    VALUES (r.leader, r.dept_id, 'leader', CURRENT_DATE, 'active', NULL, r.zone_id)
    ON CONFLICT (people, departments) DO UPDATE
      SET status = 'active', role = 'leader', zone = EXCLUDED.zone;
  END LOOP;

  -- 1c. Area-wide Minister/Pastor units follow the area overseer.
  FOR r IN
    SELECT d.id AS dept_id, a.overseer
    FROM departments d
    JOIN areas a ON a.id = d.area
    WHERE d.status = 'active'
      AND d.branch IS NULL
      AND d.zone IS NULL
      AND d.code IN ('MINISTERS', 'PASTORS')
      AND a.overseer IS NOT NULL
  LOOP
    UPDATE departments
       SET leader_person = r.overseer, updated_at = now()
     WHERE id = r.dept_id;
    UPDATE people_departments
       SET role = 'member'
     WHERE departments = r.dept_id
       AND status = 'active'
       AND role = 'leader'
       AND people <> r.overseer;
    INSERT INTO people_departments (people, departments, role, joined_at, status)
    VALUES (r.overseer, r.dept_id, 'leader', CURRENT_DATE, 'active')
    ON CONFLICT (people, departments) DO UPDATE
      SET status = 'active', role = 'leader';
  END LOOP;

  -- 2a. One Pastor per branch: branch Pastor unit and area Pastor unit.
  UPDATE people_departments pd
     SET status = 'inactive'
    FROM departments d
    JOIN branches b ON b.id = d.branch
   WHERE pd.departments = d.id
     AND pd.status = 'active'
     AND d.code LIKE 'PASTORS-%'
     AND b.pastor IS NOT NULL
     AND pd.people <> b.pastor;

  UPDATE people_departments pd
     SET status = 'inactive'
    FROM departments d
   WHERE pd.departments = d.id
     AND pd.status = 'active'
     AND d.code = 'PASTORS'
     AND d.branch IS NULL
     AND d.zone IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM branches b WHERE b.pastor = pd.people AND b.status = 'active'
     );

  INSERT INTO people_departments (people, departments, role, joined_at, status, branch, zone)
  SELECT b.pastor, d.id, 'member', CURRENT_DATE, 'active', b.id, b.zone
  FROM departments d
  JOIN branches b ON b.status = 'active' AND b.pastor IS NOT NULL
  WHERE d.status = 'active'
    AND d.code = 'PASTORS'
    AND d.branch IS NULL
    AND d.zone IS NULL
  ON CONFLICT (people, departments) DO UPDATE
    SET status = 'active',
        branch = COALESCE(people_departments.branch, EXCLUDED.branch),
        zone = COALESCE(people_departments.zone, EXCLUDED.zone);

  -- 2b. Area-level leader reflects into their home branch child unit and
  -- carries the home branch/zone on their area membership.
  FOR r IN
    SELECT d.id AS dept_id, d.leader_person,
           p.branch::text AS home_branch_id
    FROM departments d
    JOIN people p ON p.id = d.leader_person
    WHERE d.status = 'active'
      AND d.branch IS NULL
      AND d.zone IS NULL
      AND d.leader_person IS NOT NULL
  LOOP
    IF r.home_branch_id IS NOT NULL AND r.home_branch_id ~ '^[0-9a-fA-F-]{36}$' THEN
      SELECT b.id, b.zone INTO v_branch, v_zone
      FROM branches b WHERE b.id::text = r.home_branch_id LIMIT 1;

      UPDATE people_departments
         SET branch = COALESCE(branch, v_branch),
             zone = COALESCE(zone, v_zone)
       WHERE departments = r.dept_id
         AND people = r.leader_person;

      IF v_branch IS NOT NULL THEN
        SELECT d2.id INTO v_child
        FROM departments d2
        WHERE d2.parent_department = r.dept_id
          AND d2.branch = v_branch
          AND d2.status = 'active'
        LIMIT 1;

        IF v_child IS NOT NULL THEN
          UPDATE departments
             SET leader_person = r.leader_person, updated_at = now()
           WHERE id = v_child;
          UPDATE people_departments
             SET role = 'member'
           WHERE departments = v_child
             AND status = 'active'
             AND role = 'leader'
             AND people <> r.leader_person;
          INSERT INTO people_departments (people, departments, role, joined_at, status, branch, zone)
          VALUES (r.leader_person, v_child, 'leader', CURRENT_DATE, 'active', v_branch, v_zone)
          ON CONFLICT (people, departments) DO UPDATE
            SET status = 'active', role = 'leader',
                branch = EXCLUDED.branch, zone = EXCLUDED.zone;
        END IF;
      END IF;
    END IF;
  END LOOP;

  -- 3. Area-level active memberships carry their home branch/zone denorm.
  UPDATE people_departments pd
     SET branch = b.id, zone = b.zone
    FROM people p, branches b, departments d
   WHERE pd.people = p.id
     AND b.id::text = p.branch::text
     AND d.id = pd.departments
     AND pd.status = 'active'
     AND d.branch IS NULL
     AND d.zone IS NULL
     AND d.area IS NOT NULL
     AND (pd.branch IS NULL OR pd.zone IS NULL);

  -- 4. Mirror area ministry members into their branch child unit and prune
  -- stale child links so each branch count sums to the area total.
  FOR r IN
    SELECT d0.id AS area_dept_id
    FROM departments d0
    WHERE d0.status = 'active'
      AND d0.branch IS NULL
      AND d0.zone IS NULL
      AND d0.code IN (
        'USHERS', 'TEACHERS', 'AVS', 'MINISTERS',
        'CHORISTERS', 'PASTORS', 'ALTAR_WORKERS'
      )
  LOOP
    FOR v_child IN
      SELECT d1.id
      FROM departments d1
      WHERE d1.parent_department = r.area_dept_id
        AND d1.branch IS NOT NULL
        AND d1.status = 'active'
    LOOP
      -- Drop child links whose person is not an active area member or sits
      -- in a different branch.
      UPDATE people_departments pd
         SET role = CASE WHEN pd.role = 'leader' THEN 'member' ELSE pd.role END,
             status = 'inactive'
       WHERE pd.departments = v_child
         AND pd.status = 'active'
         AND NOT EXISTS (
           SELECT 1
           FROM people_departments pa
           JOIN people p ON p.id = pa.people
           JOIN departments dc ON dc.id = v_child
           JOIN branches b ON b.id = dc.branch
           WHERE pa.departments = r.area_dept_id
             AND pa.people = pd.people
             AND pa.status = 'active'
             AND p.branch::text = b.id::text
         );

      -- Add/reactivate active area members in their matching branch child.
      INSERT INTO people_departments (people, departments, role, joined_at, status, branch, zone)
      SELECT pa.people, v_child, 'member', CURRENT_DATE, 'active', dc.branch, b.zone
      FROM people_departments pa
      JOIN people p ON p.id = pa.people
      JOIN branches b ON b.id::text = p.branch::text
      JOIN departments dc ON dc.id = v_child AND dc.branch = b.id
      WHERE pa.departments = r.area_dept_id
        AND pa.status = 'active'
      ON CONFLICT (people, departments) DO UPDATE
        SET status = 'active',
            branch = EXCLUDED.branch,
            zone = EXCLUDED.zone,
            role = CASE WHEN people_departments.role = 'leader' THEN 'leader' ELSE 'member' END;
    END LOOP;
  END LOOP;
END $$;
