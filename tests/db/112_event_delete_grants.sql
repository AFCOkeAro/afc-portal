-- 0112: the event-delete route's three grants, and the boundary around them.
\i services/directus/schema/migrations/20261203_0112_event_delete_grants.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'events', 'DELETE'),
    'event-delete', '0112.1: the app role may delete an event row');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'event_budgets', 'DELETE'),
    'event-delete', '0112.1: the app role may clear an event''s budget lines');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'attendance_sessions', 'DELETE'),
    'event-delete', '0112.1: the app role may clear an event''s schedule');

  -- The grant is narrow: people and registrations are records, not event
  -- planning artefacts. If a future migration grants these by accident, the
  -- guarded route stops being the only delete path for them.
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'people', 'DELETE'),
    'event-delete', '0112.2: people still have no DELETE');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'event_registrations', 'DELETE'),
    'event-delete', '0112.2: registrations still have no DELETE');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'event_expenses', 'DELETE'),
    'event-delete', '0112.2: expenses still have no DELETE');
END
$$;
