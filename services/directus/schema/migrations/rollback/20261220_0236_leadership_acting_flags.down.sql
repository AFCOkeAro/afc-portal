-- rollback/20261220_0236_leadership_acting_flags.down.sql
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE (collection = 'areas' AND field = 'overseer_acting')
        OR (collection = 'zones' AND field = 'leader_acting')
        OR (collection = 'branches' AND field = 'pastor_acting')
        OR (collection = 'departments' AND field = 'leader_acting');
  END IF;
END $$;
ALTER TABLE departments DROP COLUMN IF EXISTS leader_acting;
ALTER TABLE branches DROP COLUMN IF EXISTS pastor_acting;
ALTER TABLE zones DROP COLUMN IF EXISTS leader_acting;
ALTER TABLE areas DROP COLUMN IF EXISTS overseer_acting;
