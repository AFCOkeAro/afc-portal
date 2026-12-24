import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 98 — consolidated yearly summary, one sheet per branch', () => {
  it('builds one yearly summary sheet per branch with Jan–Dec columns and annual total formulas', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', 'buildYearlySummaryWorkbook')
    has('apps/web/server/utils/finance-xlsx.ts', 'CONSOLIDATED YEARLY SUMMARY')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "const monthColumns = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M']",
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'formulaCell(`=SUM(B${rowNo}:M${rowNo})`',
    )
    has('apps/web/server/utils/finance-xlsx.ts', 'TOTAL REMITTANCE DUE')
    has('apps/web/server/utils/finance-xlsx.ts', 'CLOSING TOTAL BALANCE')
    has('apps/web/server/utils/finance-xlsx.ts', 'ANNUAL TOTAL')
    has('apps/web/server/utils/finance-xlsx.ts', "freezePane: 'B8'")
    has('apps/web/server/utils/finance-xlsx.ts', 'tabColor: args.tabColor')
  })

  it('uses the same header, boxed summary, profile names and rhythm as monthly templates', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', "pushSection('ATTENDANCE')")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "pushSection('TITHES, OFFERINGS & REMITTANCES')",
    )
    has('apps/web/server/utils/finance-xlsx.ts', "pushSection('CASH POSITION')")
    has('apps/web/server/utils/finance-xlsx.ts', 'pushBoxLine(')
    has('apps/web/server/utils/finance-xlsx.ts', 'YEAR-END TOTAL BALANCE')
    has('apps/web/server/utils/finance-xlsx.ts', 'profile.overseerName')
    has('apps/web/server/utils/finance-xlsx.ts', 'profile.treasurerName')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '`AREA: ${String(displayArea).toUpperCase()}`',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '`BRANCH: ${String(args.branchLabel).toUpperCase()}`',
    )
    has('apps/web/server/utils/finance-xlsx.ts', '`YEAR: ${year}`')
  })

  it('exports yearly summary workbook from the monthly summaries screen with scope filters', () => {
    const rel = 'apps/web/server/api/finance/monthly-summaries/export-yearly.xlsx.get.ts'
    assert.ok(existsSync(path.join(root, rel)))
    has(rel, 'buildYearlySummaryWorkbook')
    has(rel, 'loadMonthlySummaries')
    has(rel, 'loadFinanceAreaProfile')
    has(rel, 'consolidated-yearly-summary-${year}.xlsx')
    has(rel, "scopeType: 'branch'")
    has(rel, "rawType === 'zone'")
    has(rel, "rawType === 'area'")
    const ui = read('apps/web/components/FinanceRealStatements.vue')
    has('apps/web/components/FinanceRealStatements.vue', 'downloadYearlySummaryWorkbook')
    has(
      'apps/web/components/FinanceRealStatements.vue',
      '/api/finance/monthly-summaries/export-yearly.xlsx',
    )
    has(
      'apps/web/components/FinanceRealStatements.vue',
      'Download yearly consolidated summary XLSX',
    )
  })
})
