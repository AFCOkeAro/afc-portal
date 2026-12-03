-- 0112: let the guarded event-delete route remove an event.
--
-- Hard deletes are the exception in this schema: most registers keep history
-- and the runtime identity holds no DELETE. Events are also normally closed or
-- cancelled, not removed. The board asked for a real delete for a mistaken or
-- empty event, so the app role needs DELETE on exactly the three tables the
-- delete route touches:
--
--   events              the row itself
--   event_budgets       RESTRICT on the event FK, and every event is seeded
--                       with default budget lines
--   attendance_sessions the schedule rows (no FK to events; they would be
--                       orphaned otherwise)
--
-- The route still enforces the real control before it reaches SQL: only roles
-- with the events DELETE grant (super/area admin) can call it, the event must
-- be in the caller's scope, and an event with registrations, expenses,
-- feedback, testimonies, blessings, check-ins, attendance counts or session
-- summaries is refused with 409. The Directus policy layer keeps branch and
-- zone roles at create/read/update, so this grant does not widen them.

GRANT DELETE ON events TO directus_app;
GRANT DELETE ON event_budgets TO directus_app;
GRANT DELETE ON attendance_sessions TO directus_app;
