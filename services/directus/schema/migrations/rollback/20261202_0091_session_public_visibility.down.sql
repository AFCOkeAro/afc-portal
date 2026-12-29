-- Rollback for 0091: drop the two session flags.
ALTER TABLE attendance_sessions
  DROP COLUMN IF EXISTS public_visible,
  DROP COLUMN IF EXISTS requires_checkout;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0091 Directus field metadata removal.';
    RETURN;
  END IF;
  DELETE FROM directus_fields
   WHERE collection='attendance_sessions'
     AND field IN ('public_visible','requires_checkout');
END $$;
