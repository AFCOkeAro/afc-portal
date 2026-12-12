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
  + `GET /api/profiles/:kind/:id`): overview counts, year-over-year attendance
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
