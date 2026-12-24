/**
 * Batch 80 contract — real finance module from the Treasury workbooks.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const sqlOf = (rel) =>
  codeOf(rel)
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')

const MIGRATION =
  'services/directus/schema/migrations/20261223_0275_finance_real_module.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261223_0275_finance_real_module.down.sql'

describe('batch 80 — real finance migration (0275)', () => {
  it('creates chart, weekly, monthly statements, budgets and budget lines', () => {
    assert.ok(existsSync(path.join(root, MIGRATION)))
    assert.ok(existsSync(path.join(root, DOWN)))
    const sql = sqlOf(MIGRATION)
    for (const table of [
      'finance_accounts',
      'finance_weekly_remittances',
      'finance_monthly_statements',
      'finance_budgets',
      'finance_budget_lines',
    ]) {
      assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`))
    }
    assert.match(sql, /UNIQUE \(branch, period_month, week_no\)/)
    assert.match(sql, /UNIQUE \(scope_type, scope_id, period_month\)/)
    assert.match(sql, /UNIQUE \(scope_type, scope_id, fiscal_year\)/)
    assert.match(sql, /payments\s+jsonb NOT NULL DEFAULT '\[]'/)
    assert.ok(sql.includes("'Tithes & Offering'"))
    assert.ok(sql.includes("'Building'"))
  })

  it('guards rollback and preserves legacy finance tables', () => {
    const down = sqlOf(DOWN)
    assert.match(down, /refusing to roll back finance module: % weekly remittance/)
    assert.match(down, /refusing to roll back finance module: % monthly statement/)
    assert.match(down, /refusing to roll back finance module: % budget/)
    assert.doesNotMatch(
      down,
      /DROP TABLE IF EXISTS (weca_returns|branch_financial_records)/,
    )
    const sql = sqlOf(MIGRATION)
    assert.match(sql, /reconciliation->|reconciliation,/)
    assert.ok(sql.includes("'legacy'"))
    assert.ok(sql.includes("'formula_version', r.formula_version"))
    assert.doesNotMatch(sql, /DROP TABLE.*weca_returns/)
  })
})

describe('batch 80 — shared quarter/schema contracts', () => {
  const shared = codeOf('packages/shared/src/schemas/finance-real.ts')

  it('defines selectable Q1–Q4 quarters without fixed month lists', () => {
    assert.match(shared, /FINANCE_QUARTERS = \[1, 2, 3, 4\] as const/)
    assert.match(shared, /financeQuarterLabel/)
    assert.match(shared, /financeQuarterMonths/)
    assert.match(shared, /const start = \(quarter - 1\) \* 3 \+ 1/)
    assert.match(shared, /parseFinanceQuarters/)
    assert.match(shared, /financeQuarterSetMonths/)
    assert.doesNotMatch(shared, /\b(January|February|September)\b/)
  })

  it('validates weekly payments, statement lines and budget lines', () => {
    assert.match(shared, /FINANCE_PAYMENT_TYPES/)
    assert.match(shared, /financeWeeklyRemittanceFormSchema/)
    assert.match(shared, /tithes_offerings: requiredMoneySchema/)
    assert.match(shared, /financeStatementFormSchema/)
    assert.match(shared, /financeBankAccountSchema/)
    assert.match(shared, /financeBudgetFormSchema/)
    assert.match(shared, /monthly_phasing/)
    assert.match(shared, /financeAccountPatchSchema/)
  })
})

describe('batch 80 — server finance module semantics', () => {
  const util = codeOf('apps/web/server/utils/finance-real.ts')

  it('uses only weca-2026-01 and reads all rates from the versioned row', () => {
    assert.match(util, /CURRENT_WECA_FORMULA_VERSION = 'weca-2026-01'/)
    assert.match(util, /version: \{ _eq: CURRENT_WECA_FORMULA_VERSION \}/)
    assert.match(util, /wecaFormulaRulesSchema\.safeParse/)
    assert.match(util, /function computeWecaMonthly/)
    assert.match(util, /rules\.mf_low_min/)
    assert.match(util, /rules\.mf_high_min/)
    assert.match(util, /rules\.mf_low_rate/)
    assert.match(util, /rules\.mf_high_rate/)
    assert.match(util, /rules\.area_rate/)
    assert.match(util, /rules\.savings_rate/)
    assert.doesNotMatch(util, /\b25000\b|\b75000\b|0\.10|0\.20|0\.05/)
  })

  it('sums all weeks before applying the monthly threshold basis', () => {
    assert.match(util, /summariseWeeklyMonths/)
    assert.match(util, /current\.income \+=/)
    assert.match(util, /computeWecaMonthly\(\s*bucket\.income/)
    assert.match(util, /balance_due/)
    assert.match(util, /thresholds? apply|monthly/i)
  })

  it('statement totals validate section lines, bank accounts and cash', () => {
    assert.match(util, /computeStatementTotals/)
    assert.match(util, /bank_difference/)
    assert.match(util, /cash_difference/)
    assert.match(util, /lineContribution/)
    assert.match(util, /assertStatementAccountScope/)
    assert.match(util, /assertBudgetScopeTarget/)
  })

  it('weekly GET computes per-month summaries and respects scoped filters', () => {
    const src = codeOf('apps/web/server/api/finance/weekly-remittances/index.get.ts')
    assert.match(src, /requireCan\(scope, 'branch_financial_records', 'read'\)/)
    assert.match(src, /resolveFinanceBranchFilter/)
    assert.match(src, /summariseWeeklyMonths/)
    assert.match(src, /amounts_visible/)
    assert.match(src, /parseFiscalYear/)
  })

  it('statement routes validate active chart accounts and scope targets', () => {
    const post = codeOf('apps/web/server/api/finance/statements/index.post.ts')
    assert.match(post, /requireCan\(scope, 'branch_financial_records', 'create'\)/)
    assert.match(post, /assertStatementAccountScope/)
    assert.match(post, /statement_exists/)
    assert.match(post, /status: 'draft'/)
    const patch = codeOf('apps/web/server/api/finance/statements/[id].patch.ts')
    assert.match(patch, /statement_confirmed/)
    assert.match(patch, /statement_locked/)
    assert.match(patch, /computeStatementTotals/)
    const csv = codeOf('apps/web/server/api/finance/statements/index.get.ts')
    assert.match(csv, /resolveFinanceBranchFilter/)
    assert.match(csv, /section_totals/)
  })

  it('budget route compares selected quarter actuals against full-year budget', () => {
    const get = codeOf('apps/web/server/api/finance/budgets/index.get.ts')
    assert.match(get, /parseQuartersQuery/)
    assert.match(get, /financeQuarterSetMonths/)
    assert.match(get, /months_selected/)
    assert.match(get, /const annualized =/)
    assert.match(get, /variance/)
    assert.match(get, /Favourable/)
    assert.match(get, /monthNumbers\.length/)
    const post = codeOf('apps/web/server/api/finance/budgets/index.post.ts')
    assert.match(post, /assertBudgetScopeTarget/)
    assert.match(post, /account_duplicate/)
    const patch = codeOf('apps/web/server/api/finance/budgets/[id].patch.ts')
    assert.match(patch, /TRANSITIONS/)
    assert.match(patch, /budget_locked/)
  })

  it('new collections use server token under route capability checks', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    for (const table of [
      "'finance_accounts'",
      "'finance_weekly_remittances'",
      "'finance_monthly_statements'",
      "'finance_budgets'",
      "'finance_budget_lines'",
      "'weca_return_formulas'",
    ]) {
      const start = portal.indexOf('SERVER_TOKEN_EVENT_REGISTERS')
      const end = portal.indexOf('])', start)
      assert.ok(portal.slice(start, end).includes(table), `${table} server token allowed`)
    }
  })
})

describe('batch 80 — finance UI surfaces', () => {
  const hub = codeOf('apps/web/pages/finance/index.vue')
  const hubTabs = codeOf('apps/web/components/FinanceHubTabs.vue')

  it('replaces the simplified hub tabs with workbook finance tabs', () => {
    assert.match(hubTabs, /Weekly remittances/)
    assert.match(hubTabs, /Monthly financial summary/)
    assert.match(hubTabs, /Budgets/)
    assert.match(hubTabs, /Chart of accounts/)
    assert.match(hub, /FinanceHubTabs/)
    assert.match(hub, /FinanceRealDashboard/)
    assert.match(hub, /FinanceRealWeekly/)
    assert.match(hub, /FinanceRealStatements/)
    assert.match(hub, /FinanceRealBudgets/)
    assert.match(hub, /FinanceRealChart/)
    assert.match(hub, /LEGACY_TABS/)
    assert.doesNotMatch(hub, /FinanceSummaryView|FinanceRecordsView|FinanceReturnsView/)
  })

  it('weekly view shows monthly WECA position, area/savings retained and payments', () => {
    const src = codeOf('apps/web/components/FinanceRealWeekly.vue')
    assert.match(src, /Monthly WECA position/)
    assert.match(src, /Thresholds apply to the month total, not a single week/)
    assert.match(src, /Area 5%/)
    assert.match(src, /Savings 5%/)
    assert.match(src, /Missionary Funds/)
    assert.match(src, /inflowAccountOptions|paymentAccountOptions/)
    assert.match(src, /\/api\/finance\/weekly-remittances/)
  })

  it('monthly summary view renders automatic branch/zone/area lines and bank/cash totals', () => {
    const src = codeOf('apps/web/components/FinanceRealStatements.vue')
    assert.match(src, /FINANCE_QUARTERS/)
    assert.match(src, /detailSections/)
    assert.match(src, /Closing bank/)
    assert.match(src, /Closing cash/)
    assert.match(src, /\/api\/finance\/monthly-summaries/)
    assert.match(src, /Download monthly statement XLSX/)
  })

  it('budgets view lets multiple Q1–Q3 quarters be selected', () => {
    const src = codeOf('apps/web/components/FinanceRealBudgets.vue')
    assert.match(src, /FINANCE_QUARTERS/)
    assert.match(src, /toggleQuarter/)
    assert.match(src, /FinanceQuarter\[\]/)
    assert.match(src, /Review quarters/)
    assert.match(src, /Budget performance review/)
    assert.match(src, /Full-year budget/)
    assert.match(src, /Annualized/)
    assert.match(src, /Interpretation/)
    assert.match(src, /\/api\/finance\/budgets/)
  })

  it('chart view is grouped by workbook sections and filters by scope', () => {
    const src = codeOf('apps/web/components/FinanceRealChart.vue')
    assert.match(src, /FINANCE_SECTIONS/)
    assert.match(src, /Code/)
    assert.match(src, /Account name/)
    assert.match(src, /All scopes/)
    assert.match(src, /\/api\/finance\/chart/)
  })

  it('formula page surfaces only weca-2026-01 and monthly threshold basis', () => {
    const src = codeOf('apps/web/pages/finance/formulas.vue')
    assert.match(src, /row\.version === 'weca-2026-01'/)
    assert.match(src, /Weekly threshold basis: per month/)
    assert.match(src, /Missionary Funds/)
  })

  it('navigation exposes the new finance tabs and hides legacy simplified entries', () => {
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Weekly remittances'/)
    assert.match(nav, /to: '\/finance\?tab=weekly'/)
    assert.match(nav, /to: '\/finance\?tab=statements'/)
    assert.match(nav, /to: '\/finance\?tab=budgets'/)
    assert.match(nav, /to: '\/finance\?tab=chart'/)
    assert.match(nav, /label: 'Legacy records'[\s\S]*?inSidebar: false/)
  })
})
