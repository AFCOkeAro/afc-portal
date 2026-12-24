/**
 * Batch 83 contract — finance follow-ups: branch-only budgets rolled up to
 * zone/area, Q4 quarter selection, Account codes parity with the imported
 * chart and monthly statement Remittances using the 2026 formula ratio.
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

describe('batch 83 — branch-only budgets with zone/area roll-up', () => {
  it('migration 0276 restricts budget scope to branch and restores on rollback', () => {
    const migration =
      'services/directus/schema/migrations/20261223_0276_branch_only_budgets.sql'
    const down =
      'services/directus/schema/migrations/rollback/20261223_0276_branch_only_budgets.down.sql'
    assert.ok(existsSync(path.join(root, migration)))
    assert.ok(existsSync(path.join(root, down)))
    const sql = sqlOf(migration)
    assert.match(sql, /DROP CONSTRAINT IF EXISTS finance_budgets_scope_type_check/)
    assert.match(sql, /CHECK \(scope_type = 'branch'\)/)
    assert.match(sql, /scope_type <> 'branch'/)
    assert.match(sqlOf(down), /CHECK \(scope_type IN \('branch', 'zone', 'area'\)\)/)
    assert.ok(existsSync(path.join(root, 'tests/db/202_branch_only_budgets.sql')))
  })

  it('budget routes reject zone only and allow branch/area writes', () => {
    const post = codeOf('apps/web/server/api/finance/budgets/index.post.ts')
    assert.match(post, /budget_zone_consolidated/)
    assert.match(post, /Zone budgets are calculated from the sum of branch budgets/)
    const patch = codeOf('apps/web/server/api/finance/budgets/[id].patch.ts')
    assert.match(patch, /budget_zone_consolidated/)
    assert.match(patch, /String\(existing\.scope_type\) === 'zone'/)
  })

  it('GET budgets aggregates branch budgets and actuals for zone/area targets', () => {
    const get = codeOf('apps/web/server/api/finance/budgets/index.get.ts')
    assert.match(get, /aggregateTarget/)
    assert.match(get, /aggregateBranchIds/)
    assert.match(get, /scope_type: \{ _eq: 'branch' \}/)
    assert.match(get, /scope_id: \{ _in: aggregateBranchIds \}/)
    assert.match(get, /branch_budgets: budgets\.length/)
    assert.match(get, /aggregate: true/)
    assert.match(get, /actualsForScope\('branch', aggregateBranchIds\)/)
    assert.match(get, /buildRows\('branch', budgetByAccount, actuals\)/)
  })

  it('budget UI shows zone/area roll-up and only edits branch budgets', () => {
    const ui = codeOf('apps/web/components/FinanceRealBudgets.vue')
    assert.match(ui, /Zone budget is the sum of branch budgets/)
    assert.match(ui, /Area budget uses area accounts/)
    assert.match(ui, /canEditBudget/)
    assert.match(ui, /isZoneScope/)
    assert.match(ui, /v-if="!isZoneScope"/)
    assert.match(ui, /scope_type: form\.scope_type/)
  })
})

describe('batch 83 — Q1–Q4 quarter selection everywhere', () => {
  it('shared quarters include Q4 and parser accepts it', () => {
    const shared = codeOf('packages/shared/src/schemas/finance-real.ts')
    assert.match(shared, /FINANCE_QUARTERS = \[1, 2, 3, 4\] as const/)
    assert.match(shared, /\/\^Q\?\(\[1-4\]\)\$\//)
    assert.match(shared, /financeQuarterMonths/)
    const util = codeOf('apps/web/server/utils/finance-real.ts')
    assert.match(util, /Q1, Q2, Q3 and Q4/)
  })
})

describe('batch 83 — Account codes URL uses the imported workbook chart', () => {
  it('renders FinanceRealChart rather than the old starter account codes panel', () => {
    const page = codeOf('apps/web/pages/finance/account-codes.vue')
    assert.match(page, /<FinanceRealChart \/>/)
    assert.doesNotMatch(page, /<FinanceAccountCodesPanel/)
    assert.match(page, /same register as Finance → Chart of accounts/)
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Account codes'[\s\S]*?inSidebar: false/)
  })
})

describe('batch 83/86 — monthly summary auto-applies the 2026 formula ratio', () => {
  const ui = codeOf('apps/web/components/FinanceRealStatements.vue')
  const summary = codeOf('apps/web/server/utils/finance-summary.ts')

  it('reads the current 2026 formula row and computes preview from Tithes & Offering', () => {
    assert.match(summary, /getCurrentWecaFormula/)
    assert.match(summary, /computeWecaMonthly/)
    assert.match(summary, /tithes_offerings/)
    const formula = codeOf('apps/web/server/utils/finance-real.ts')
    assert.match(formula, /rules\.mf_low_min/)
    assert.match(formula, /rules\.mf_high_min/)
    assert.match(formula, /rules\.mf_low_rate/)
    assert.match(formula, /rules\.mf_high_rate/)
    assert.match(formula, /rules\.area_rate/)
    assert.match(formula, /rules\.savings_rate/)
    assert.match(ui, /WECA 2026 formula/)
    assert.match(ui, /Area projects/)
    assert.match(ui, /Savings/)
  })

  it('auto-fills branch MF remittance lines automatically without manual apply', () => {
    assert.match(summary, /20% missionary/i)
    assert.match(summary, /10% missionary/i)
    assert.match(summary, /remittance/)
    assert.match(ui, /formula_version/)
    assert.doesNotMatch(ui, /Apply 2026 formula to MF remittance lines/)
  })
})
