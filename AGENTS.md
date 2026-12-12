
## Board conventions (Dec 2026)
Every new page/card follows docs/planning/ux-conventions.md — filters, multi-select, comma formatting, Frequency count/Average attendance, deltas+percent, chart tooltips, bulk-select tables, latest-with-data defaults.

## New-feature definition of done (policies + tests) — Dec 12, 2026
When adding any feature that touches data:
1. **Plan the grants first**: add the (collection, action) pair to
   `packages/shared/src/role-matrix.ts` with the intended scope per role —
   the contract test `tests/web/policy-parity.contract.mjs` fails at PR time
   when a route gates a pair the matrix does not plan.
2. **Ship the collection + registration + grants together**: a new table's
   migration includes its directus_collections / directus_fields rows and the
   SQL GRANTs for directus_app (0141 pattern; CI replay catches gaps).
3. **Prove the Directus policy rows exist**: run
   `node scripts/ops/policy-parity-audit.mjs --env=<target>` (or wait for the
   Monday timers) — it compares the matrix against the live policy rows and
   lists every missing row.
4. **Route tests**: features with routes ship tests (contract or DB suite)
   that exercise the capability gate the way staff roles hit it.

Weekly: policy-parity audits run on both hosts (Mondays 06:00 prod /
06:30 staging UTC), writing /var/log/afc-policy-audit.log and notifying the
board Telegram chat when /etc/afc-telegram.env is configured.
