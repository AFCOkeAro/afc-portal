-- 0175: tasks.branch becomes nullable for area-wide event tasks.
--
-- Generated tasks (minutes checklist, template apply) for area-wide
-- events have no branch to stamp, and Directus refused the insert
-- ("Value can't be null") — the generic generation error reported
-- Dec 2026. Branch remains the normal scope handle for church tasks;
-- event tasks are found through related_type/related_id instead.
-- Idempotent.

DO $$
BEGIN
  IF to_regclass('public.tasks') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE tasks ALTER COLUMN branch DROP NOT NULL;
END $$;
