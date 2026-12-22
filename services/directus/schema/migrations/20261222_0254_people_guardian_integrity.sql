-- 0254: guardian integrity guard on people (Dec 2026).
--
-- Prevent self-guardians, non-person/archived guardian values, minor
-- guardians and circular guardian chains (the sharp practices seen in teen
-- guardian records). The portal routes also validate and auto-create/link a
-- guardian household; this database trigger is the final boundary for every
-- writer.
--
-- Also repairs pre-existing invalid links by clearing them and flagging the
-- person for office profile review, and reclassifies same-household children
-- whose surname differs from the guardian as "relative".

CREATE OR REPLACE FUNCTION people_guardian_validate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g record;
  uuid_pattern CONSTANT text :=
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
BEGIN
  IF NEW.guardian IS NULL THEN
    RETURN NEW;
  END IF;
  IF btrim(NEW.guardian) = '' THEN
    NEW.guardian := NULL;
    RETURN NEW;
  END IF;
  IF NEW.guardian !~* uuid_pattern THEN
    RAISE EXCEPTION 'guardian must be an existing adult person record'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.id IS NOT NULL AND NEW.guardian::uuid = NEW.id THEN
    RAISE EXCEPTION 'a person cannot be their own guardian'
      USING ERRCODE = '23514';
  END IF;
  SELECT id, status, is_minor, date_of_birth, guardian
    INTO g
    FROM people
   WHERE id = NEW.guardian::uuid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'guardian person record not found'
      USING ERRCODE = '23514';
  END IF;
  IF COALESCE(g.status, 'active') <> 'active' THEN
    RAISE EXCEPTION 'guardian record must be active'
      USING ERRCODE = '23514';
  END IF;
  IF g.is_minor IS TRUE
     OR (g.date_of_birth IS NOT NULL
         AND date_part('year', age(CURRENT_DATE, g.date_of_birth)) < 18) THEN
    RAISE EXCEPTION 'a guardian must be an adult (18+), not another minor'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.id IS NOT NULL AND EXISTS (
    WITH RECURSIVE chain(id) AS (
      SELECT NEW.guardian::uuid
      UNION
      SELECT p.guardian::uuid
        FROM chain c
        JOIN people p ON p.id = c.id
       WHERE p.guardian ~* uuid_pattern
    )
    SELECT 1 FROM chain WHERE id = NEW.id
  ) THEN
    RAISE EXCEPTION 'guardian chain cannot loop back to this person'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Repair pre-existing direct invalid guardian links (non-UUID, missing,
-- inactive, self or a minor). Flag the record for the office to re-link an
-- adult guardian instead of leaving the bad pointer in place.
UPDATE people p
SET guardian = NULL,
    profile_review_pending = true,
    profile_review_at = COALESCE(profile_review_at, now())
WHERE p.guardian IS NOT NULL
  AND (
    btrim(p.guardian) = ''
    OR p.guardian !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR NOT EXISTS (
      SELECT 1
        FROM people g
       WHERE g.id = CASE
               WHEN p.guardian ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 THEN p.guardian::uuid
             END
         AND COALESCE(g.status, 'active') = 'active'
         AND g.is_minor IS NOT TRUE
         AND (
           g.date_of_birth IS NULL
           OR date_part('year', age(CURRENT_DATE, g.date_of_birth)) >= 18
         )
         AND g.id <> p.id
    )
  );

-- Repair longer circular guardian chains left by earlier imports.
WITH RECURSIVE walk(start_id, current_id, seen, is_cycle) AS (
  SELECT p.id,
         p.guardian::uuid,
         ARRAY[p.id],
         false
    FROM people p
   WHERE p.guardian ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  UNION ALL
  SELECT w.start_id,
         g.guardian::uuid,
         w.seen || g.id,
         (g.guardian::uuid = ANY (w.seen)) OR (g.guardian::uuid = g.id)
    FROM walk w
    JOIN people g ON g.id = w.current_id
   WHERE NOT w.is_cycle
     AND g.guardian ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND cardinality(w.seen) < 64
),
cycles AS (
  SELECT DISTINCT start_id AS id FROM walk WHERE is_cycle
)
UPDATE people p
SET guardian = NULL,
    profile_review_pending = true,
    profile_review_at = COALESCE(profile_review_at, now())
FROM cycles c
WHERE p.id = c.id;

-- Reclassify existing same-household children from another surname as
-- relatives rather than children. Compare the child's surname tokens against
-- both guardian name fields because imported names are sometimes reversed.
WITH pairs AS (
  SELECT p.id,
         ARRAY(
           SELECT tok
             FROM unnest(
               regexp_split_to_array(
                 lower(regexp_replace(coalesce(p.last_name, ''),
                   '[^[:alnum:]]+', ' ', 'g')),
                 '[[:space:]]+'
               )
             ) AS tok
            WHERE tok <> ''
              AND tok NOT IN ('mr', 'mrs', 'miss', 'and')
         ) AS child_tokens,
         ARRAY(
           SELECT tok
             FROM unnest(
               regexp_split_to_array(
                 lower(regexp_replace(
                   coalesce(g.first_name, '') || ' ' || coalesce(g.last_name, ''),
                   '[^[:alnum:]]+', ' ', 'g')),
                 '[[:space:]]+'
               )
             ) AS tok
            WHERE tok <> ''
         ) AS guardian_tokens
    FROM people p
    JOIN people g
      ON p.guardian ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND g.id = p.guardian::uuid
   WHERE p.household IS NOT NULL
     AND p.household = g.household
     AND p.household_role = 'child'
)
UPDATE people p
SET household_role = 'relative'
FROM pairs
WHERE p.id = pairs.id
  AND cardinality(pairs.child_tokens) > 0
  AND cardinality(pairs.guardian_tokens) > 0
  AND NOT (pairs.child_tokens && pairs.guardian_tokens);

DROP TRIGGER IF EXISTS people_guardian_integrity_check ON people;
CREATE TRIGGER people_guardian_integrity_check
  BEFORE INSERT OR UPDATE OF guardian ON people
  FOR EACH ROW EXECUTE FUNCTION people_guardian_validate();
