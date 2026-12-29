import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 102 — monthly statement total colour, multiple banks and budget variance workbook', () => {
  it('colours total cells and keeps multiple configured bank accounts on the monthly statement', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', "const totalFill = 'FFE5DFEC'")
    has('apps/web/server/utils/finance-xlsx.ts', 'const totalNumberStyle = cellStyle({')
    has('apps/web/server/utils/finance-xlsx.ts', 'const boldNumberStyle = cellStyle({')
    has('apps/web/server/utils/finance-xlsx.ts', 'fill: totalFill')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'configuredAccounts.forEach((account, index) => {',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'const configuredAccounts = summary.bank_accounts ?? []',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'formulaCell(\n      `=SUM(E${accountStart}:E${cashInHandRow})`',
    )
  })

  it('builds a professional budget variance workbook for all chart-of-account lines', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', 'buildBudgetVarianceWorkbook')
    has('apps/web/server/utils/finance-xlsx.ts', 'BUDGET VARIANCE ANALYSIS')
    has('apps/web/server/utils/finance-xlsx.ts', "valueCell('CODE/SAGE', headerStyle)")
    has('apps/web/server/utils/finance-xlsx.ts', "valueCell('CODE Q/B', headerStyle)")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "valueCell('CHART OF ACCOUNT / DESCRIPTION', headerStyle)",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "valueCell('FULL-YEAR BUDGET (₦)', headerStyle)",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "valueCell('ACTUAL TO DATE (₦)', headerStyle)",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "valueCell('ANNUALIZED ACTUAL (₦)', headerStyle)",
    )
    has('apps/web/server/utils/finance-xlsx.ts', "valueCell('VARIANCE (₦)', headerStyle)")
    has('apps/web/server/utils/finance-xlsx.ts', "valueCell('VARIANCE %', headerStyle)")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "valueCell('INTERPRETATION', headerStyle)",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "valueCell('VARIANCE EXPLANATION', headerStyle)",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'No budget or actual recorded for this account.',
    )
    has('apps/web/server/utils/finance-xlsx.ts', 'Annualized actual is on budget.')
    has('apps/web/server/utils/finance-xlsx.ts', 'budgetExplanation(')
    has('apps/web/server/utils/finance-xlsx.ts', 'FULL-YEAR BUDGET')
    has('apps/web/server/utils/finance-xlsx.ts', 'FAVOURABLE / ADVERSE')
    has('apps/web/server/utils/finance-xlsx.ts', "name: 'Budget Variance'")
  })

  it('exports the budget workbook from the budget page with selected scope and budget', () => {
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/finance/budgets/export.xlsx.get.ts'),
      ),
    )
    const rel = 'apps/web/server/api/finance/budgets/export.xlsx.get.ts'
    has(rel, 'loadFinanceBudgets')
    has(rel, 'amounts_restricted')
    has(rel, 'budget_id')
    has(rel, 'buildBudgetVarianceWorkbook')
    has(rel, 'loadFinanceAreaProfile')
    has(rel, 'budget-variance-${scopePart}-${budget.fiscal_year}.xlsx')
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/utils/finance-budget-report.ts')),
    )
    const ui = read('apps/web/components/FinanceRealBudgets.vue')
    has('apps/web/components/FinanceRealBudgets.vue', 'downloadBudgetWorkbook')
    has('apps/web/components/FinanceRealBudgets.vue', '/api/finance/budgets/export.xlsx')
    has('apps/web/components/FinanceRealBudgets.vue', 'Download budget variance XLSX')
  })
})
