-- 0148: widen people_departments role check to the full shared enum.
--
-- The portal schema (DEPARTMENT_MEMBER_ROLES) and departments UI offer
-- treasurer/secretary junction roles, but the DB check constraint from the
-- original schema only allowed member/leader/assistant. Assigning a
-- treasurer or secretary (create or reactivation) hit Postgres 23514 →
-- Directus 500 on PATCH /items/people_departments/:id. Widen the check to
-- match the shared enum exactly.

DO $$
BEGIN
  IF to_regclass('public.people_departments') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE people_departments
    DROP CONSTRAINT IF EXISTS people_departments_role_check;
  ALTER TABLE people_departments
    ADD CONSTRAINT people_departments_role_check
    CHECK (role = ANY (ARRAY['member','leader','assistant','treasurer','secretary']));
END $$;
