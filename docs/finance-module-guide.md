# Finance module guide

The Finance hub at `/finance` is built around the Treasury workbook model. It
replaces the earlier simplified WECA-only finance pages in the portal
navigation; the old `branch_financial_records` and `weca_returns` tables are
preserved untouched and their confirmed monthly rows are copied into the
statement archive as read-only legacy statements.

## Tabs

- **Dashboard** — live counts across the chart, weekly remittances, monthly
  statements, budgets and allowances, plus the current `weca-2026-01` formula
  summary.
- **Weekly remittances** — capture each week with **Bank** and **Cash**
  amounts separately; their sum is the week total and weeks 1–5 form the
  monthly income. Payments are selected from the active branch chart of
  accounts with its SAGE/Q-B code shown; Faith City Project is available as
  a manual 2026 formula input. Each week is submitted then confirmed
  individually, and confirming a week locks it. The monthly position applies
  the 2026 formula on that monthly total.
- **Monthly statements** — branch and area statements laid out by the
  workbook sections (Cash inflow, Inter-company, Capital, Programme,
  Revenue/recurrent, Remittances) with bank and cash columns, bank account
  balances, cash in hand and a live reconciliation total. The Remittances
  section previews and applies the 2026 formula ratio on branch Tithes &
  Offering. Statements move draft → submitted → confirmed; submitted
  statements lock content edits.
- **Budgets** — pick any combination of Q1–Q4 (months are derived from the
  selected quarters, never fixed in the page). **Branch budgets** are captured
  per branch, **zone budgets are automatically consolidated sums of their
  branch budgets/actuals** (read-only), and **area budgets are captured on
  area chart accounts** and compare against area monthly statements.
- **Chart of accounts** — the 158 workbook-derived branch and area account
  lines with SAGE/Q-B codes, section and scope filters.
- **Allowances** — restricted staff allowance schedule: region, **area**,
  person (auto-picked from people), designation, branch (auto-picked from
  churches), basic stipend, data, housekeep, vehicle, driver, fuel, newspaper,
  others and monthly total. S/N was removed. Visible only to area and super
  administrators (`finance_allowances` capability).

## Formula and thresholds

Only `weca-2026-01` is used by the new module. Rates and thresholds are read
from that version row in `weca_return_formulas`; no rate or threshold is
copied into page or route code. Weekly remittance thresholds are applied per
month. Area projects and savings are retained, not remitted; total due is
Missionary Funds + Intervention + Faith City. Intervention and Faith City
remain manual inputs.

## Permissions

`branch_financial_records` covers weekly/statement/budget access (branch admin
own branch, zone read, area/super full); `finance_account_codes` covers the
chart (staff read, area/super write); `finance_allowances` is area/super only.
Amounts are hidden from roles outside the finance set. New tables are
read/written through the server token only after those route checks.

## Migrations

- `0275` creates the chart, weekly remittances, monthly statements, budgets
  and budget lines, seeds the workbook chart and archives confirmed
  simplified monthly records with original values in `reconciliation.legacy`.
- `0276` → `0278`: budget scope ends at branch + area; zone is consolidated
  from branches and never stored as a budget row.
- `0277` creates `finance_allowances`; `0279` changes District to Area, adds
  person/branch links and removes S/N.
- `0280` adds separate weekly bank/cash columns and backfills existing rows.

Rollback scripts guard operational data and restore the previous schema.
Production carries the chart and formula setup; staging carries demo finance
and allowance rows for module testing.
