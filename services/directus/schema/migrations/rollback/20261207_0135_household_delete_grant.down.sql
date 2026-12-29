-- Rollback for 0135: revoke household deletion again.
--
-- Restores the no-DELETE ceiling. Household rows created while the grant
-- stood keep working; only fresh DELETEs are refused.

REVOKE DELETE ON households FROM directus_app;
