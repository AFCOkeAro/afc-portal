import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)
describe('batch 88 — finance summary enhancements', () => {
  it('submission chart component and API', () => {
    assert.ok(
      existsSync(path.join(root, 'apps/web/components/FinanceRealSubmissionChart.vue')),
    )
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/finance/submission-chart.get.ts')),
    )
    has(
      'apps/web/components/FinanceRealSubmissionChart.vue',
      'Submission chart — branch by month',
    )
    has('apps/web/components/FinanceRealSubmissionChart.vue', 'flex w-20 gap-0.5')
    has('apps/web/components/FinanceRealSubmissionChart.vue', 'Missing / no remittance')
    has('apps/web/components/FinanceHubTabs.vue', 'Submission Chart')
  })
  it('summary details modal, weekly inflows and summary XLSX', () => {
    has('apps/web/components/FinanceRealStatements.vue', 'Cash inflow by week')
    has('apps/web/components/FinanceRealStatements.vue', 'Total cash inflow')
    has('apps/web/components/FinanceRealStatements.vue', 'Monthly Summary')
    has('apps/web/server/utils/finance-summary.ts', 'weekly_inflows')
    has('apps/web/server/utils/finance-xlsx.ts', 'buildMonthlySummaryWorkbook')
    assert.ok(
      existsSync(
        path.join(
          root,
          'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
        ),
      ),
    )
  })
  it('single code labels, bank accounts, intervention restriction, faith city and transfer funds', () => {
    has('apps/web/components/FinanceRealChart.vue', '>Code<')
    has(
      'apps/web/components/FinanceRealWeekly.vue',
      "account.sage_code || account.qb_code || ''",
    )
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261224_0283_bank_accounts.sql',
        ),
      ),
    )
    has('apps/web/server/utils/portal.ts', 'finance_bank_accounts')
    has('apps/web/server/utils/finance-xlsx.ts', 'configuredAccounts')
    has('apps/web/server/utils/finance-summary.ts', 'canManageIntervention')
    has('apps/web/server/utils/finance-summary.ts', 'legacyFaithCity')
    has(
      'apps/web/server/api/finance/branch-settings/index.patch.ts',
      'canManageIntervention',
    )
    assert.ok(
      existsSync(path.join(root, 'apps/web/server/api/finance/available-funds.get.ts')),
    )
    has(
      'apps/web/components/FinanceRealBankTransfers.vue',
      'Available bank before transfer',
    )
  })
})
