-- 0104: let the app insert a resource linked to a session.
--
-- 0061 added event_resources.session_id and granted UPDATE only. The share
-- form inserts the column when a handout is linked to a session, so the
-- insert failed with 42501 even though the route had validated the session.
GRANT INSERT (session_id) ON event_resources TO directus_app;
