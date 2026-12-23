/**
 * Batch 85 contract — finance corrections: weekly bank/cash + chart account
 * payments, zone/area budget rules, allowance person/branch/area form.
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

describe('batch 85 — weekly remittance bank + cash and chart-account payments', () => {
  const migration =
    'services/directus/schema/migrations/20261223_0280_weekly_cash_bank.sql'
  const ui = codeOf('apps/web/components/FinanceRealWeekly.vue')
  const util = codeOf('apps/web/server/utils/finance-real.ts')
  const get = codeOf('apps/web/server/api/finance/weekly-remittances/index.get.ts')
  const post = codeOf('apps/web/server/api/finance/weekly-remittances/index.post.ts')
  const patch = codeOf('apps/web/server/api/finance/weekly-remittances/[id].patch.ts')
  const shared = codeOf('packages/shared/src/schemas/finance-real.ts')

  it('migration 0280 stores bank_amount and cash_amount per week', () => {
    assert.ok(existsSync(path.join(root, migration)))
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261223_0280_weekly_cash_bank.down.sql',
        ),
      ),
    )
    const sql = sqlOf(migration)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS bank_amount numeric\(14,2\)/)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS cash_amount numeric\(14,2\)/)
    assert.match(sql, /SET bank_amount = tithes_offerings, cash_amount = 0/)
    assert.ok(existsSync(path.join(root, 'tests/db/204_weekly_cash_bank.sql')))
  })

  it('weekly schema/API accept bank + cash and persist the week total', () => {
    assert.match(shared, /bank_amount: lineAmount/)
    assert.match(shared, /cash_amount: lineAmount/)
    assert.match(shared, /account: uuidSchema\.optional\(\)/)
    assert.match(post, /bank_amount: bank\.toFixed\(2\)/)
    assert.match(post, /cash_amount: cash\.toFixed\(2\)/)
    assert.match(post, /tithes_offerings: roundMoney\(bank \+ cash\)\.toFixed\(2\)/)
    assert.match(patch, /body\.bank_amount = bank\.toFixed\(2\)/)
    assert.match(patch, /body\.cash_amount = cash\.toFixed\(2\)/)
    assert.match(get, /'bank_amount'/)
    assert.match(get, /'cash_amount'/)
  })

  it('monthly summary sums weeks 1-5 and separates bank/cash totals', () => {
    assert.match(util, /bank_total: number/)
    assert.match(util, /cash_total: number/)
    assert.match(util, /current\.bank \+=/)
    assert.match(util, /current\.cash \+=/)
    assert.match(util, /current\.income \+=/)
    assert.match(util, /bank_total: roundMoney\(bucket\.bank\)/)
    assert.match(util, /cash_total: roundMoney\(bucket\.cash\)/)
  })

  it('weekly UI takes Bank and Cash inputs, shows week total, and explains per-week confirmation', () => {
    assert.match(ui, /label="Bank amount"/)
    assert.match(ui, /label="Cash amount"/)
    assert.match(ui, /label="Week total"/)
    assert.match(ui, /rowBank\(row\)/)
    assert.match(ui, /rowCash\(row\)/)
    assert.match(ui, /rowTotal\(row\)/)
    assert.match(ui, /Each week is confirmed separately/)
    assert.match(ui, /label="Submit week"/)
    assert.match(ui, /label="Confirm week"/)
    assert.match(ui, /Monthly WECA position/)
  })

  it('payment picker uses the long chart-of-accounts list with codes, plus Faith City manual input', () => {
    assert.match(ui, /\/api\/finance\/chart/)
    assert.match(ui, /branchChartAccounts/)
    assert.match(ui, /account\.scope_level === 'branch'/)
    assert.match(ui, /const code = \[account\.sage_code, account\.qb_code\]/)
    assert.match(ui, /value: account\.id/)
    assert.match(ui, /Manual · Faith City Project/)
    assert.match(ui, /manual:faith_city/)
    assert.match(ui, /label="Chart account"/)
    assert.match(ui, /paymentTypeForAccount/)
    assert.match(ui, /paymentAccountValue/)
  })
})

describe('batch 85 — zone is consolidated, area has its own budget', () => {
  const migration =
    'services/directus/schema/migrations/20261223_0278_budget_area_own.sql'
  const get = codeOf('apps/web/server/api/finance/budgets/index.get.ts')
  const post = codeOf('apps/web/server/api/finance/budgets/index.post.ts')
  const patch = codeOf('apps/web/server/api/finance/budgets/[id].patch.ts')
  const ui = codeOf('apps/web/components/FinanceRealBudgets.vue')

  it('migration 0278 allows branch + area and refuses zone', () => {
    assert.ok(existsSync(path.join(root, migration)))
    const sql = sqlOf(migration)
    assert.match(sql, /CHECK \(scope_type IN \('branch', 'area'\)\)/)
    assert.match(sql, /WHERE scope_type = 'zone'/)
    assert.ok(existsSync(path.join(root, 'tests/db/202_branch_only_budgets.sql')))
  })

  it('API keeps zone as aggregate and captures area on area accounts/statements', () => {
    assert.match(get, /requestedType === 'zone' && requestedScopeId/)
    assert.match(
      get,
      /aggregateTarget\.type === 'zone'|zoneById\.get\(aggregateTarget\.id\)/,
    )
    assert.match(get, /actualsForScope\('branch', aggregateBranchIds\)/)
    assert.match(get, /scope_type: \{ _in: \['branch', 'area'\] \}/)
    assert.match(get, /actualsForScope\(targetType, targetIds\)/)
    assert.match(post, /budget_zone_consolidated/)
    assert.match(patch, /budget_zone_consolidated/)
  })

  it('budget UI edits branch/area, not zone, with the right scope accounts', () => {
    assert.match(ui, /isZoneScope/)
    assert.match(ui, /Zone budget is the sum of branch budgets/)
    assert.match(ui, /Area budget uses area accounts/)
    assert.match(ui, /form\.scope_type === 'branch' \? branchOptions : areaOptions/)
    assert.match(ui, /const level = form\.scope_type === 'branch' \? 'branch' : 'area'/)
    assert.match(ui, /scope_type: form\.scope_type/)
    assert.match(ui, /v-if="!isZoneScope"/)
  })
})

describe('batch 85 — allowance form uses person/branch pickers, Area and no S/N', () => {
  const migration =
    'services/directus/schema/migrations/20261223_0279_allowance_fields.sql'
  const ui = codeOf('apps/web/components/FinanceRealAllowances.vue')
  const post = codeOf('apps/web/server/api/finance/allowances/index.post.ts')
  const shared = codeOf('packages/shared/src/schemas/finance-real.ts')

  it('migration renames district to area, adds person/branch links and drops S/N', () => {
    assert.ok(existsSync(path.join(root, migration)))
    const sql = sqlOf(migration)
    assert.match(sql, /RENAME COLUMN district TO area/)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS person uuid/)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS branch uuid/)
    assert.match(sql, /DROP COLUMN IF EXISTS serial_no/)
    assert.match(sql, /person uuid REFERENCES people\(id\) ON DELETE SET NULL/)
    assert.match(sql, /branch uuid REFERENCES branches\(id\) ON DELETE SET NULL/)
    assert.ok(existsSync(path.join(root, 'tests/db/203_finance_allowances.sql')))
  })

  it('shared schema and API use Area + person/branch without S/N', () => {
    assert.match(shared, /area: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(120\)/)
    assert.match(shared, /person: uuidSchema\.nullish\(\)/)
    assert.match(shared, /branch: uuidSchema\.nullish\(\)/)
    assert.doesNotMatch(shared, /serial_no: z\.coerce/)
    assert.match(post, /person: form\.person \?\? null/)
    assert.match(post, /branch: form\.branch \?\? null/)
  })

  it('UI has person and branch auto-pick lists, Area label, and no S/N or District', () => {
    assert.match(ui, /usePersonSearch\(\)/)
    assert.match(ui, /label="Person"/)
    assert.match(ui, /type a name to search/i)
    assert.match(ui, /label="Name \(auto from person\)"/)
    assert.match(ui, /label="Branch"/)
    assert.match(ui, /branchOptions/)
    assert.match(ui, /label="Area"/)
    assert.match(ui, /Area/)
    assert.doesNotMatch(ui, /S\/N/)
    assert.doesNotMatch(ui, /District/)
    assert.doesNotMatch(ui, /serial_no/)
    assert.doesNotMatch(ui, /district/)
  })
})
