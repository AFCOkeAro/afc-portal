-- 0092: membership writer grants for the expanded profile (AFC-1355 follow-up).
--
-- The public membership route writes the combined people.address and the
-- WhatsApp consent row with the server token. The database role directus_app
-- only held SELECT on consent_records and no INSERT on people.address, so
-- every membership that reached the write failed with 42501 after the person
-- row had already been created. The route maps that to a 502; the WordPress
-- handler then shows "membership saved, event place not confirmed".
--
-- people.address exists in the production Directus schema but was never in the
-- versioned migration sequence, so the scratch database used by the control
-- suite did not have it. Add it defensively (no-op where it already exists)
-- before granting the two columns/table the route actually writes. The consent
-- register remains append-only for the app (no DELETE/UPDATE).

ALTER TABLE people ADD COLUMN IF NOT EXISTS address text;

COMMENT ON COLUMN people.address IS
  'Combined postal address line written by the public membership form; the structured address_* columns remain the source of truth.';

GRANT INSERT (address), UPDATE (address) ON people TO directus_app;
GRANT INSERT ON consent_records TO directus_app;
