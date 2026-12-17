# Board conventions for portal surfaces (Dec 2026)

These are standing conventions from board feedback — every new page and card
MUST follow them. They apply to all dashboards, list pages and reports.

## Filters

- Every list page and dashboard gets the shared **PageFilterBar**
  (Area → Zone → Branch cascade). Office dashboard shows the pattern.
- The People hub keeps its **multi-select ScopeFilter** pattern (multiple
  areas/zones/branches, deselect to clear) — the board explicitly prefers
  multi-select + deselect. New hubs should use it for people-scoped data.
- Servers MUST narrow with fail-closed rules (foreign id = 403, never empty).
- Zone/area picks resolve to **branch ids** before querying people-like
  collections that carry only `branch` (dashboard.get is the reference).
- Defaults must **land on data**: default windows snap to the latest period
  with records (finance dashboard/summary pattern), never a current-month
  zero view when history is imported.

## Numbers and figures

- Thousands get **comma separators** (`~/utils/format.ts` formatInt /
  formatMoney). Money keeps 2dp.
- Attendance terminology: **"Frequency count"** (number of sessions recorded)
  and **"Average attendance"** (total ÷ frequency). Never say "Sessions" for
  the headline card.
- Comparisons show the **difference AND percent up/down**
  (`formatDelta`, `delta_remittance` + `delta_pct`).
- Cards on dashboards **link to their records** (ScoreCard `to`), scoped
  where the page supports a filter.

## Charts

- Every chart element gets a **native tooltip** (`<title>` in the SVG):
  trend dots show label + value; donut rings show label, value and **%**.

## Tables

- Tables get **bulk selection + group actions** (finance records is the
  reference: checkbox column, select-all page, bulk bar, honest per-row
  errors, audited server transitions).

## Registers and edges

- Transfers: destination may be **outside the area** — "Other" takes a typed
  name (`transfers.other_branch`, to_branch null); approval marks completed
  without moving the person (0143).
- Imports: worship attendance is **totals-only until 2027** (male/female
  splits start with 2027 captures); headcount-only sessions surface as
  `other (Unsplit headcount)` in the report.
- Finance: MF/savings/area lines are computed, never stored; statuses move
  draft → submitted → confirmed with audited actor stamps.

## Dashboards

- Church office transfers are **people moves**, never money.
- Dashboard customization (reorder/hide/new cards) is the agreed next build:
  per-user layout persistence + a card catalog; follow the ScoreCard `to`
  convention for anything added.

## Profiles (Dec 12, 2026)

- Branch/Zone/Area pages are **progress-report profiles** (`HierarchyProfileView`
  - `GET /api/profiles/:kind/:id`): overview counts, year-over-year attendance
    with growth %, blessings by type, workers by ministry, departmental heads
    (assign button), branches details table, conference centres, AVS/outreach,
    finance (role-gated), events + expenses (role-gated), frontage, history,
    timeline.
- The report **year defaults to the latest year with a recorded headcount**
  (never the current year when history is imported). `?year=` overrides.
- Role gates: finance needs `branch_financial_records` read; expenses need
  `event_expenses` read.
- Brand: **AFC navy** is `primary` (afc token ramp in main.css @theme,
  selected in app.config.ts); gold (`afc-gold`) is the accent. Green is gone.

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

This is enforced in review alongside the UX conventions in `docs/planning/ux-conventions.md`. Do not add a new plain table without these four controls; if retrofitting an existing table, bring it up to the standard in the same change.
