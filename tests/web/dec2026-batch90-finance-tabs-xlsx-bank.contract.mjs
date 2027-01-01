import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 90 — grouped finance tabs, template XLSX styling, summary remittance and bank controls', () => {
  it('groups finance tabs like the youth hub', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/components/FinanceHubTabs.vue')))
    const tabs = read('apps/web/components/FinanceHubTabs.vue')
    has('apps/web/components/FinanceHubTabs.vue', 'Weekly Remittances')
    has('apps/web/components/FinanceHubTabs.vue', 'Submission Chart')
    has('apps/web/components/FinanceHubTabs.vue', 'Expenses & Cash Controls')
    has('apps/web/components/FinanceHubTabs.vue', 'Monthly Financial Summary')
    has('apps/web/components/FinanceHubTabs.vue', 'Budgets')
    has('apps/web/components/FinanceHubTabs.vue', 'Chart of Accounts')
    has('apps/web/components/FinanceHubTabs.vue', 'Current Formula')
    has('apps/web/components/FinanceHubTabs.vue', 'FinanceHubGroup')
    assert.match(tabs, /groups/)
    has('apps/web/pages/finance/index.vue', '<FinanceHubTabs')
    has('apps/web/pages/finance/formulas.vue', '<FinanceHubTabs')
  })

  it('shows 5% projects and savings in monthly summary remittance totals', () => {
    const ui = read('apps/web/components/FinanceRealStatements.vue')
    has('apps/web/components/FinanceRealStatements.vue', 'overallRemittance')
    has('apps/web/components/FinanceRealStatements.vue', '5% Area Projects')
    has('apps/web/components/FinanceRealStatements.vue', '5% Savings Fund')
    has('apps/web/components/FinanceRealStatements.vue', 'Total cash inflow')
    has('apps/web/components/FinanceRealStatements.vue', 'Total remittance')
    has('apps/web/components/FinanceRealStatements.vue', 'selectedRemittanceExtras')
    assert.match(ui, /selected\.area_retained/)
    assert.match(ui, /selected\.savings_retained/)
  })

  it('turns bank configuration into a button/modal with all accounts and current balances', () => {
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/finance/bank-accounts/overview.get.ts'),
      ),
    )
    const overview = read('apps/web/server/api/finance/bank-accounts/overview.get.ts')
    has('apps/web/server/api/finance/bank-accounts/overview.get.ts', 'current_balance')
    has('apps/web/server/api/finance/bank-accounts/overview.get.ts', 'latestOnly: true')
    has('apps/web/server/api/finance/bank-accounts/index.get.ts', "'opening_balance'")
    has(
      'apps/web/server/api/finance/bank-accounts/index.post.ts',
      'opening_balance: form.opening_balance',
    )
    const hubTabs = read('apps/web/components/FinanceHubTabs.vue')
    has('apps/web/components/FinanceHubTabs.vue', 'Bank accounts')
    has('apps/web/components/FinanceHubTabs.vue', 'Branch settings')
    const bankUi = read('apps/web/components/FinanceRealBankAccounts.vue')
    has('apps/web/components/FinanceRealBankAccounts.vue', 'Bank accounts')
    has(
      'apps/web/components/FinanceRealBankAccounts.vue',
      '/api/finance/bank-accounts/overview',
    )
    has('apps/web/components/FinanceRealBankAccounts.vue', 'Current bank balance')
    has('apps/web/components/FinanceRealBankAccounts.vue', 'Current balance')
    const branchUi = read('apps/web/components/FinanceRealBranchSettings.vue')
    has('apps/web/components/FinanceRealBranchSettings.vue', 'Branch settings')
    has(
      'apps/web/components/FinanceRealBranchSettings.vue',
      'Pays intervention funds monthly',
    )
    has('apps/web/components/FinanceRealBranchSettings.vue', 'saveIntervention')
    assert.ok(hubTabs.includes('bank-accounts'))
    assert.ok(!/live bank balance from overview/.test(overview))
  })

  it('supports rich styled, merged and formula XLSX matching the shared Treasury samples', () => {
    const xlsx = read('apps/web/server/utils/xlsx.ts')
    has('apps/web/server/utils/xlsx.ts', 'export interface XlsxStyle')
    has('apps/web/server/utils/xlsx.ts', 'export interface XlsxCellObject')
    has('apps/web/server/utils/xlsx.ts', 'merges?: string[]')
    has('apps/web/server/utils/xlsx.ts', 'freezePane?: string')
    has('apps/web/server/utils/xlsx.ts', 'showGridLines?: boolean')
    has('apps/web/server/utils/xlsx.ts', 'mergeCells')
    has('apps/web/server/utils/xlsx.ts', 'cellStyles')
    has('apps/web/server/utils/xlsx.ts', 'formulaBody')
    const finance = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', "name: 'Ebrima'")
    has('apps/web/server/utils/finance-xlsx.ts', "name: 'Arial'")
    has('apps/web/server/utils/finance-xlsx.ts', "merges: ['C1:D1', 'C2:D2']")
    has('apps/web/server/utils/finance-xlsx.ts', 'A1:K1')
    has('apps/web/server/utils/finance-xlsx.ts', 'A2:K2')
    has('apps/web/server/utils/finance-xlsx.ts', "freezePane: 'D1'")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "tabColor: isArea ? 'FF00B050' : 'FFFF0000'",
    )
    has('apps/web/server/utils/finance-xlsx.ts', '0.2362204724')
    assert.match(finance, /rules: WecaFormulaRules/)
    assert.match(finance, /percentLabel\(lowRate\)/)
    assert.match(finance, /percentLabel\(areaRate\)/)
    has(
      'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
      'rules: formula.rules',
    )
  })

  it('includes configured opening balances in monthly opening balances and latest balances', () => {
    const summary = read('apps/web/server/utils/finance-summary.ts')
    has('apps/web/server/utils/finance-summary.ts', 'latestOnly?: boolean')
    has('apps/web/server/utils/finance-summary.ts', 'latestOnly && months.length === 0')
    has('apps/web/server/utils/finance-summary.ts', 'account.opening_balance ?? 0')
    has('apps/web/server/utils/finance-real.ts', 'financeVisibleZoneIds')
  })
})
