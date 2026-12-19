-- 0229: restore INSERT/UPDATE grants for the badge template columns added in 0193.
-- Migration 0189 granted column-level INSERT on event_print_jobs before
-- branch_name/team_name existed; when 0193 added those columns the Directus
-- app role could still SELECT them but every POST /items/event_print_jobs
-- failed with "permission denied for table event_print_jobs".
GRANT INSERT (branch_name, team_name)
  ON event_print_jobs TO directus_app;
GRANT UPDATE (branch_name, team_name)
  ON event_print_jobs TO directus_app;
