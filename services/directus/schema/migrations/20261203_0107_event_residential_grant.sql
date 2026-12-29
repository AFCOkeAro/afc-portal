-- 0107: let the app write the residential flag on events.
--
-- 20261202_0099 added is_residential for the accommodation slice but did not
-- extend the events column grants. A staff event save (and the duplicate
-- route, which copies every writable event column) therefore failed with
-- 42501. Grant exactly the two actions the form uses.
GRANT INSERT (is_residential) ON events TO directus_app;
GRANT UPDATE (is_residential) ON events TO directus_app;
