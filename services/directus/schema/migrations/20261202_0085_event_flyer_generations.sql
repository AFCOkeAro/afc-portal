-- 0085: flyer generation counter (board direction 2026-12-02).
--
-- The overview reports how many flyers were generated, but generation happens
-- in the browser on the confirmation page and was never recorded. One narrow
-- event row per download/share keeps the count real without storing the
-- registrant, the photo or the resulting image.
--
-- Append-only register: the public proxy inserts, staff read/aggregate. No
-- UPDATE/DELETE grant, so a count cannot be rewritten.

CREATE TABLE IF NOT EXISTS event_flyer_generations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event       uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  channel     text NOT NULL DEFAULT 'download'
                CHECK (channel IN
                  ('download', 'native', 'whatsapp', 'facebook', 'x',
                   'instagram', 'tiktok', 'linkedin', 'telegram', 'copy')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE event_flyer_generations IS
  'AFC-1400: one row per flyer download/share from the public confirmation page. Event only; no registrant identity, photo or image bytes.';

CREATE INDEX IF NOT EXISTS event_flyer_generations_event_idx
  ON event_flyer_generations (event, created_at);

GRANT SELECT, INSERT ON event_flyer_generations TO directus_app;
REVOKE ALL ON event_flyer_generations FROM PUBLIC;
