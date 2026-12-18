-- 0215: allow household wizard to write people.household / household_role on INSERT (Dec 2026).
-- 0020 granted SELECT/UPDATE on these columns but omitted INSERT, so the
-- guided family wizard (new household and add-to-existing-household) failed
-- with Postgres "permission denied for table people".

GRANT INSERT (household, household_role) ON people TO directus_app;
