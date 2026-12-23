# Finance module guide (batch 80)

The Finance hub at `/finance` is now built around the Treasury workbook
model. It replaces the earlier simplified WECA-only finance pages in the
portal navigation; the old `branch_financial_records` and `weca_returns`
tables are preserved untouched and their confirmed monthly rows are copied
into the statement archive as read-only legacy statements.

## Tabs

- **Dashboard** — live counts across the chart, weekly remittances, monthly
  statements and budgets, plus the current `weca-2026-01` formula summary.
- **Weekly remittances** — capture each week's tithes/offerings and payments
  (Missionary Funds, intervention, Faith City, area, savings, project or
  other) with teller, bank and date. The monthly position sums all weeks in
  the month first, then applies the 2026 formula on that monthly income.
- **Monthly statements** — branch and area statements laid out by the
  workbook sections (Cash inflow, Inter-company, Capital, Programme,
  Revenue/recurrent, Remittances) with bank and cash columns, bank account
  balances, cash in hand and a live reconciliation total. Statements move
  draft → submitted → confirmed; submitted statements lock content edits.
- **Budgets** — pick any combination of Q1–Q4 (months are derived
  from the selected quarters, never fixed in the page), enter annual account
  budgets, and compare annualized actuals from submitted/confirmed branch
  statements. Variance interpretation is favourable/adverse by income or
  expense section.
- **Chart of accounts** — the 158 workbook-derived branch and area account
  lines with SAGE/Q-B codes, section and scope filters.

## Formula and thresholds

Only `weca-2026-01` is used by the new module. Rates and thresholds are read
from that version row in `weca_return_formulas`; no rate or threshold is
copied into page or route code. Weekly remittance thresholds are applied per
month. Area projects and savings are retained, not remitted; total due is
Missionary Funds + Intervention + Faith City.

## Permissions

The portal route capability checks use the existing finance grants:
`branch_financial_records` for weekly/statement/budget access (branch admin
own branch, zone read, area/super full) and `finance_account_codes` for the
chart (staff read, area/super write). Amounts are hidden from roles outside
the finance set. New tables are read/written through the server token only
after those route checks.

## Migration / rollback

Migration `20261223_0275_finance_real_module.sql` creates `finance_accounts`,
`finance_weekly_remittances`, `finance_monthly_statements`,
`finance_budgets` and `finance_budget_lines`, seeds the workbook chart and
copies confirmed simplified monthly records into archived statements with
their original income, computed lines and total preserved in
`reconciliation.legacy`. The rollback refuses while operational rows exist
and never drops the legacy simplified finance tables.

## Allowances schedule

The **Allowances** tab is the restricted staff allowance schedule from the
Treasury allowances workbook: region, district, S/N, name, designation,
zone/branch, basic stipend, data, housekeep, vehicle, driver, fuel,
newspaper, others and monthly total. It is visible only to **area and super
administrators** (`finance_allowances` capability), with add/edit/archive/
delete actions and search/district/status filters. Migration `0277` creates
`finance_allowances`; production starts empty until the final allowance
template is approved. Staging carries the workbook rows for module testing.
