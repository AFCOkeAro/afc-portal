-- 0245: branch breakdown of area ministry units (board Dec 2026).
--
-- The area-wide ministry units (USHERS, TEACHERS, AVS, MINISTERS,
-- CHORISTERS, PASTORS, ALTAR_WORKERS) keep their existing members (e.g.
-- Ushers 71 for the whole area). For every active branch in the same area
-- this migration creates/reuses a child department under the area unit
-- (parent_department = area unit, branch = branch, zone = null,
-- area = branch area) and links only that branch's active members whose
-- worker_roles match the unit prefix as role='member'.
--
-- No leaders are assigned: leader_person stays null and no role='leader'
-- junction rows are created. Existing leadership roles are never overwritten.
-- Idempotent: rerunning reuses child codes and existing junction pairs.

DO $$
DECLARE
  u RECORD;
  b RECORD;
  person_row RECORD;
  v_pattern text;
  v_key text;
  v_code text;
  v_child uuid;
BEGIN
  FOR u IN
    SELECT id, code, department_type, area, name
    FROM departments
    WHERE status = 'active'
      AND branch IS NULL
      AND zone IS NULL
      AND area IS NOT NULL
      AND code IN (
        'USHERS',
        'TEACHERS',
        'AVS',
        'MINISTERS',
        'CHORISTERS',
        'PASTORS',
        'ALTAR_WORKERS'
      )
    ORDER BY code
  LOOP
    v_pattern := CASE u.code
      WHEN 'USHERS' THEN '^usher'
      WHEN 'TEACHERS' THEN '^teacher'
      WHEN 'AVS' THEN '^avs(\s|$|\()'
      WHEN 'MINISTERS' THEN '^minister(\s|$|\()'
      WHEN 'CHORISTERS' THEN '^chorister'
      WHEN 'PASTORS' THEN '^pastor(\s|$|\()'
      WHEN 'ALTAR_WORKERS' THEN '^altar\s+worker'
      ELSE NULL
    END;
    CONTINUE WHEN v_pattern IS NULL;

    FOR b IN
      SELECT id, code, name
      FROM branches
      WHERE status = 'active'
        AND area = u.area
      ORDER BY name
    LOOP
      v_key := upper(
        regexp_replace(
          coalesce(nullif(btrim(b.code), ''), nullif(btrim(b.name), ''), b.id::text),
          '[^A-Za-z0-9]+',
          '-',
          'g'
        )
      );
      v_code := u.code || '-' || v_key;
      SELECT id INTO v_child FROM departments WHERE code = v_code LIMIT 1;
      IF v_child IS NULL THEN
        INSERT INTO departments (
          name,
          code,
          department_type,
          branch,
          zone,
          area,
          parent_department,
          leader_person,
          description,
          status,
          custom_roles
        )
        VALUES (
          u.name || ' — ' || b.name,
          v_code,
          u.department_type,
          b.id,
          NULL,
          u.area,
          u.id,
          NULL,
          'Branch ministry unit — ' || u.name || ' (' || b.name || '). Members only; no leader assigned.',
          'active',
          '[]'::jsonb
        )
        RETURNING id INTO v_child;
      ELSE
        UPDATE departments
        SET parent_department = COALESCE(parent_department, u.id),
            area = COALESCE(area, u.area),
            branch = COALESCE(branch, b.id),
            updated_at = now()
        WHERE id = v_child;
      END IF;

      FOR person_row IN
        SELECT person.id
        FROM people person
        WHERE person.status = 'active'
          AND person.branch IS NOT NULL
          AND person.branch::text = b.id::text
          AND person.branch::text ~ '^[0-9a-fA-F-]{36}$'
          AND EXISTS (
            SELECT 1
            FROM unnest(COALESCE(person.worker_roles, ARRAY[]::text[])) AS role_label
            WHERE role_label ~* v_pattern
          )
      LOOP
        INSERT INTO people_departments (
          people,
          departments,
          role,
          joined_at,
          status
        )
        VALUES (person_row.id, v_child, 'member', CURRENT_DATE, 'active')
        ON CONFLICT (people, departments) DO UPDATE
        SET status = 'active',
            role = CASE
              WHEN people_departments.role IN (
                'leader',
                'assistant',
                'treasurer',
                'secretary'
              ) THEN people_departments.role
              ELSE 'member'
            END
        WHERE people_departments.status <> 'active'
           OR people_departments.role IS NULL
           OR btrim(people_departments.role) = '';
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

COMMENT ON TABLE departments IS
  'Departments/groups tree. Area ministry units may have per-branch child departments (0245) linked by parent_department with branch placement.';
