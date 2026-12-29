-- 0214: normalise all-lowercase person and department/group names to proper case (Dec 2026).
-- Idempotent: only touches values whose letters are entirely lower-case.

UPDATE people
   SET first_name = initcap(lower(first_name))
 WHERE first_name = lower(first_name)
   AND first_name <> upper(first_name);

UPDATE people
   SET last_name = initcap(lower(last_name))
 WHERE last_name = lower(last_name)
   AND last_name <> upper(last_name);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'people'
      AND column_name = 'preferred_name'
  ) THEN
    UPDATE people
       SET preferred_name = initcap(lower(preferred_name))
     WHERE preferred_name IS NOT NULL
       AND preferred_name = lower(preferred_name)
       AND preferred_name <> upper(preferred_name);
  END IF;
END $$;

UPDATE departments
   SET name = initcap(lower(name))
 WHERE name = lower(name)
   AND name <> upper(name);
