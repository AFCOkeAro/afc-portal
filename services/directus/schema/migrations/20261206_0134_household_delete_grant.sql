-- 0134: allow deleting empty households.
--
-- Household rows are containers, not identities: the portal may delete one
-- only when no member points at it (the route refuses otherwise and unlinks
-- archived leftovers first), and people rows themselves stay
-- never-hard-deleted per retention. Nothing else changes; the least-
-- privilege ceiling stays column-scoped everywhere else.

GRANT DELETE ON households TO directus_app;
