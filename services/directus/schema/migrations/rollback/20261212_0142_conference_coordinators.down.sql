-- Rollback 0142: drop the coordinator FK columns again.
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'conference_centres'
      AND field IN ('avs_coordinator', 'elementary_superintendent');
  END IF;
END $$;

REVOKE ALL (avs_coordinator, elementary_superintendent)
  ON conference_centres FROM directus_app;

ALTER TABLE conference_centres
  DROP COLUMN IF EXISTS avs_coordinator,
  DROP COLUMN IF EXISTS elementary_superintendent;
