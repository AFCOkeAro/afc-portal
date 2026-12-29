import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 96 — cash worksheet reflects weekly remittances and other inflows', () => {
  it('adds worksheet other chart inflows schema with guarded rollback', () => {
    const up = read(
      'services/directus/schema/migrations/20261224_0287_cash_certificate_other_inflows.sql',
    )
    has(
      'services/directus/schema/migrations/20261224_0287_cash_certificate_other_inflows.sql',
      'other_inflows jsonb',
    )
    has(
      'services/directus/schema/migrations/20261224_0287_cash_certificate_other_inflows.sql',
      'directus_fields',
    )
    const down = read(
      'services/directus/schema/migrations/rollback/20261224_0287_cash_certificate_other_inflows.down.sql',
    )
    has(
      'services/directus/schema/migrations/rollback/20261224_0287_cash_certificate_other_inflows.down.sql',
      'refusing to roll back 0287',
    )
    assert.ok(existsSync(path.join(root, 'apps/web/server/utils/finance-cash.ts')))
  })

  it('auto-syncs saved worksheet to the matching weekly remittance and inflows', () => {
    const util = read('apps/web/server/utils/finance-cash.ts')
    has('apps/web/server/utils/finance-cash.ts', 'syncWorksheetToWeeklyRemittance')
    has('apps/web/server/utils/finance-cash.ts', '/items/finance_weekly_remittances')
    has('apps/web/server/utils/finance-cash.ts', '/items/finance_inflows')
    has('apps/web/server/utils/finance-cash.ts', 'Auto-filled from Daily Cash Worksheet')
    has('apps/web/server/utils/finance-cash.ts', 'findOtherContributionsAccount')
    has('apps/web/server/utils/finance-cash.ts', '5011402')
    has('apps/web/server/utils/finance-cash.ts', 'confirmed_locked')
    has(
      'apps/web/server/api/finance/cash-certificates/index.post.ts',
      'syncWorksheetToWeeklyRemittance',
    )
    has(
      'apps/web/server/api/finance/cash-certificates/index.post.ts',
      'prepareWorksheetInflows',
    )
    has('apps/web/server/api/finance/cash-certificates/index.post.ts', 'other_inflows')
    has(
      'apps/web/server/api/finance/cash-certificates/index.post.ts',
      'cashWorksheetWeekCount',
    )
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'weekCount')
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'certificate_id')
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'source: row')
    has(
      'apps/web/server/api/finance/cash-certificates/index.get.ts',
      'other_contributions_total',
    )
    has(
      'apps/web/server/api/finance/cash-certificates/index.get.ts',
      'other_inflows_total',
    )
  })

  it('uses the number of Sundays in the month for S1–S5 weeks', () => {
    const util = read('apps/web/server/utils/finance-cash.ts')
    has('apps/web/server/utils/finance-cash.ts', 'sundayDatesInMonth')
    has('apps/web/server/utils/finance-cash.ts', 'cashWorksheetWeekCount')
    const chart = read('apps/web/server/api/finance/submission-chart.get.ts')
    has('apps/web/server/api/finance/submission-chart.get.ts', 'month.sundays.length')
    const cert = read('apps/web/components/FinanceRealCashCertificate.vue')
    has('apps/web/components/FinanceRealCashCertificate.vue', 'week_count')
    has('apps/web/components/FinanceRealCashCertificate.vue', 'S1–S')
    const weekly = read('apps/web/components/FinanceRealWeekly.vue')
    has('apps/web/components/FinanceRealWeekly.vue', 'weeksInMonth')
    has('apps/web/components/FinanceRealWeekly.vue', 'formWeekOptions')
    has('apps/web/server/api/finance/weekly-budgets/index.get.ts', 'sundayDatesInMonth')
  })

  it('offers other income / cash inflows on the worksheet and maps other contributions', () => {
    const ui = read('apps/web/components/FinanceRealCashCertificate.vue')
    has(
      'apps/web/components/FinanceRealCashCertificate.vue',
      'Other Income / Cash Inflows',
    )
    has(
      'apps/web/components/FinanceRealCashCertificate.vue',
      '802008-BR · Other Contributions',
    )
    has('apps/web/components/FinanceRealCashCertificate.vue', 'other_inflows')
    has('apps/web/components/FinanceRealCashCertificate.vue', '/api/finance/chart')
    has('apps/web/components/FinanceRealCashCertificate.vue', 'Weekly remittance S')
  })

  it('puts Submission Chart first in the Finance tabs with proper-case labels and global heading/tab capitalization', () => {
    const tabs = read('apps/web/components/FinanceHubTabs.vue')
    assert.ok(tabs.indexOf("key: 'submission'") < tabs.indexOf("key: 'dashboard'"))
    for (const label of [
      "label: 'Submission Chart'",
      "label: 'Dashboard'",
      "label: 'Weekly Remittances'",
      "label: 'Cash Certificate'",
      "label: 'Expenses & Cash Controls'",
      "label: 'Weekly Budget'",
      "label: 'Requisitions'",
      "label: 'Monthly Financial Summary'",
      "label: 'Bank Reconciliation'",
      "label: 'Chart of Accounts'",
      "label: 'Current Formula'",
    ]) {
      assert.ok(tabs.includes(label), `FinanceHubTabs has ${label}`)
    }
    const css = read('apps/web/assets/css/main.css')
    has('apps/web/assets/css/main.css', 'text-transform: capitalize')
    has('apps/web/assets/css/main.css', 'h1,')
    has('apps/web/assets/css/main.css', 'nav[aria-label] button')
  })
})
