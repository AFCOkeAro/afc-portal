-- 0144: transfers INSERT column grants match what the create route writes.
--
-- 0013 granted a narrow INSERT column set on transfers; the create route
-- always writes transfer_type / destination_country / created_at /
-- updated_at too, so EVERY transfer create failed at the store (500
-- "Directus request to /items/transfers failed") regardless of destination
-- type. 0143 added other_branch; this completes the route's write set.
--
-- transfer_type / destination_country are written by the create route and
-- exist in production but were missing from schema history (added by hand,
-- like the seed-era departments) — the CI scratch replay refused the grants
-- because the columns did not exist yet at 0144's point. Register them
-- idempotently here so schema history matches the live shape, then grant.
ALTER TABLE transfers
  ADD COLUMN IF NOT EXISTS transfer_type text NOT NULL DEFAULT 'domestic',
  ADD COLUMN IF NOT EXISTS destination_country text;

COMMENT ON COLUMN transfers.transfer_type IS
  'Domestic (branch-to-branch within the area) or international (outside the country).';
COMMENT ON COLUMN transfers.destination_country IS
  'Destination country for international transfers.';

GRANT INSERT (transfer_type), INSERT (destination_country),
      INSERT (created_at), INSERT (updated_at)
  ON transfers TO directus_app;
