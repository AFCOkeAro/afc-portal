-- 0143: transfers to an outside-area branch.
--
-- Transfers carried to_branch NOT NULL (0013): every destination had to be a
-- portal branch. Board request Dec 2026: branches occasionally transfer
-- people OUTSIDE the area, where no portal branch row exists — the name
-- must be typed for reference. to_branch becomes nullable with an
-- other_branch text; exactly one of the two must be present. Approval of an
-- outside transfer marks the transfer completed WITHOUT moving the person's
-- home branch (people.branch is a portal-branch FK; an outside branch has no
-- row to point at) — the route guards that.
ALTER TABLE transfers
  ALTER COLUMN to_branch DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS other_branch text;

ALTER TABLE transfers
  DROP CONSTRAINT IF EXISTS transfers_destination_required;
ALTER TABLE transfers
  ADD CONSTRAINT transfers_destination_required
  CHECK (to_branch IS NOT NULL OR (other_branch IS NOT NULL AND btrim(other_branch) <> ''));

COMMENT ON COLUMN transfers.other_branch IS
  'Typed destination branch name for transfers outside the area (to_branch null). Reference only: approval does not move the person home branch.';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
VALUES ('transfers', 'other_branch')
ON CONFLICT DO NOTHING;
END $$;

GRANT SELECT (other_branch), INSERT (other_branch), UPDATE (other_branch)
  ON transfers TO directus_app;
