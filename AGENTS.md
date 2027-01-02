## Run-log hygiene hard rule (AFC-1526, Dec 25 2026)

Never run `env`, `printenv`, `export -p`, bare `set`, or `env | grep ...` in a tool call. Tool output is captured verbatim into the Paperclip run log, and a `grep` pipe prints matching secret VALUES — it is not redaction. To inspect variable names only, run `bash scripts/safe-env-names.sh`. Read a single value only through its purpose-built path. See `docs/security/credential-surface-scan.md` §9.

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

## Table standard — every existing and future table (Dec 2026)

All portal tables, including new features and existing list/register tables, MUST provide:

1. **Sorting** — clickable column headers. Use `SortableTh` for client-sorted tables or rely on the global `plugins/table-sort.client.ts` header sorter; never leave a data table unsortable (opt out only with `data-no-sort` for action/checkbox columns).
2. **Filters** — a search input plus relevant select filters above the table, narrowing the rows actually shown (server-side where the API paginates; fail-closed scope rules still apply).
3. **Column visibility** — a `ColumnVisibilityMenu` bound to `useColumnVisibility('<page-key>', columns)` with per-user persistence. Every data column has a `TableColumnDef` with key/label/value; CSV export uses `orderedVisibleColumns`.
4. **Export** — CSV export of the filtered set using the visible columns.

This is enforced in review alongside the UX conventions in `docs/planning/ux-conventions.md`, and by `tests/web/table-standard.contract.mjs`, which freezes the remaining legacy gaps. Do not add a new plain table without these four controls; if retrofitting an existing table, bring it up to the standard in the same change and remove it from the legacy allowlist.
