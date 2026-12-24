import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 101 — yearly summary rename, consolidation and exact yearly financial statement', () => {
  it('renames yearly summary workbook, fixes rows 3/4, narrows summary box, adds consolidation and aligned signatures', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', 'CONSOLIDATED YEARLY SUMMARY')
    has('apps/web/server/utils/finance-xlsx.ts', "uniqueSheetName('CONSOLIDATION', used)")
    has('apps/web/server/utils/finance-xlsx.ts', 'ALL BRANCHES (${args.branches.length})')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'rowHeights: { 1: 18.75, 2: 14.25, 3: 6, 4: 20, 5: 4, 6: 24, 7: 16 }',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'merges.push(`A${rowNumber}:D${rowNumber}`)',
    )
    has('apps/web/server/utils/finance-xlsx.ts', '– Signature……………………………….….…….')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '– Date…………………………………….………….. ${signatureDate}',
    )
    has(
      'apps/web/server/api/finance/monthly-summaries/export-yearly.xlsx.get.ts',
      'consolidated-yearly-summary-${year}.xlsx',
    )
    has(
      'apps/web/components/FinanceRealStatements.vue',
      'Download yearly consolidated summary XLSX',
    )
  })

  it('builds the exact yearly financial statement template with opening + Jan–Dec + year total groups', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', 'buildYearlyFinancialStatementWorkbook')
    has('apps/web/server/utils/finance-xlsx.ts', 'buildYearlyFinancialStatementSheet')
    has('apps/web/server/utils/finance-xlsx.ts', 'const STATEMENT_MONTH_COLS = [')
    has('apps/web/server/utils/finance-xlsx.ts', "const fillHeader = 'FF1F4E78'")
    has('apps/web/server/utils/finance-xlsx.ts', "const fillInput = 'FFFFF2CC'")
    has('apps/web/server/utils/finance-xlsx.ts', "const fillSection = 'FFD9E1F2'")
    has('apps/web/server/utils/finance-xlsx.ts', "const fillGreen = 'FFE2EFDA'")
    has('apps/web/server/utils/finance-xlsx.ts', "const fillClosing = 'FFFCE4D6'")
    has('apps/web/server/utils/finance-xlsx.ts', 'OPENING - DECEMBER')
    has('apps/web/server/utils/finance-xlsx.ts', 'YEAR TOTAL')
    has('apps/web/server/utils/finance-xlsx.ts', 'CASH  INFLOW')
    has('apps/web/server/utils/finance-xlsx.ts', 'CAPITAL EXPENDITURE CASH OUTFLOW')
    has('apps/web/server/utils/finance-xlsx.ts', 'PROGRAMME EXPENDITURE OUTFLOW')
    has('apps/web/server/utils/finance-xlsx.ts', 'REVENUE EXPENDITURE OUTFLOW')
    has('apps/web/server/utils/finance-xlsx.ts', 'CASH REMITTANCE TO WECA')
    has('apps/web/server/utils/finance-xlsx.ts', 'TOTAL EXPENDITURE OUTFLOW (B+C+D+E)')
    has('apps/web/server/utils/finance-xlsx.ts', 'BALANCE CARRIED FORWARD  A-(B+C+D+E)')
    has('apps/web/server/utils/finance-xlsx.ts', '=-${bankLetter}${rowNo}')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      has(
        'apps/web/server/utils/finance-xlsx.ts',
        '=SUM(${bankLetter}${firstCellRow}:${bankLetter}${lastCellRow})',
      ),
    )
    has('apps/web/server/utils/finance-xlsx.ts', "uniqueSheetName('CONSOLIDATION', used)")
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      "title: 'BRANCH YEARLY FINANCIAL STATEMENT - JANUARY TO DECEMBER'",
    )
  })

  it('adds a separate yearly statement export and button', () => {
    const rel =
      'apps/web/server/api/finance/monthly-summaries/export-yearly-statement.xlsx.get.ts'
    assert.ok(existsSync(path.join(root, rel)))
    has(rel, 'buildYearlyFinancialStatementWorkbook')
    has(rel, 'fullLines: true')
    has(rel, '`${year - 1}-12`')
    has(rel, 'consolidated-yearly-statement-${year}.xlsx')
    const ui = read('apps/web/components/FinanceRealStatements.vue')
    has(
      'apps/web/components/FinanceRealStatements.vue',
      'downloadYearlyStatementWorkbook',
    )
    has(
      'apps/web/components/FinanceRealStatements.vue',
      '/api/finance/monthly-summaries/export-yearly-statement.xlsx',
    )
    has(
      'apps/web/components/FinanceRealStatements.vue',
      'Download yearly consolidated statement XLSX',
    )
  })
})
