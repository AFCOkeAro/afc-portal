import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 94 — approved 2026 finance templates', () => {
  it('adds bank reconciliation, weekly budget, cash certificate and requisition schema with guarded rollback', () => {
    const up = read(
      'services/directus/schema/migrations/20261224_0285_finance_templates_2026.sql',
    )
    for (const table of [
      'finance_bank_statements',
      'finance_weekly_budgets',
      'finance_weekly_budget_requests',
      'finance_weekly_cash_certificates',
      'finance_requisition_links',
      'finance_requisitions',
    ]) {
      has(
        'services/directus/schema/migrations/20261224_0285_finance_templates_2026.sql',
        table,
      )
    }
    has(
      'services/directus/schema/migrations/20261224_0285_finance_templates_2026.sql',
      'GRANT SELECT, INSERT, UPDATE, DELETE ON',
    )
    const down = read(
      'services/directus/schema/migrations/rollback/20261224_0285_finance_templates_2026.down.sql',
    )
    has(
      'services/directus/schema/migrations/rollback/20261224_0285_finance_templates_2026.down.sql',
      'refusing to roll back finance template tables: records exist',
    )
    assert.match(down, /DROP TABLE IF EXISTS finance_requisitions/)
    // authoritative 2026 statement line list: adds 2 area lines and renames 4
    const lines = read(
      'services/directus/schema/migrations/20261224_0286_bank_statement_lines_2026.sql',
    )
    has(
      'services/directus/schema/migrations/20261224_0286_bank_statement_lines_2026.sql',
      'Area contri transferred to Area joint account',
    )
    has(
      'services/directus/schema/migrations/20261224_0286_bank_statement_lines_2026.sql',
      'Area HQ contributions for Area joint activities',
    )
    assert.equal((lines.match(/UPDATE finance_accounts SET name/g) ?? []).length, 4)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261224_0286_bank_statement_lines_2026.down.sql',
        ),
      ),
    )
  })

  it('builds bank reconciliation per bank account/month with Excel/CSV import and auto remittance override', () => {
    has(
      'apps/web/server/api/finance/bank-reconciliation/index.get.ts',
      "getPortalScope(event, { audience: 'finance' })",
    )
    has(
      'apps/web/server/api/finance/bank-reconciliation/index.get.ts',
      'remittance_paid_next_month',
    )
    has('apps/web/server/api/finance/bank-reconciliation/index.get.ts', 'auto_remittance')
    has('apps/web/server/api/finance/bank-reconciliation/import.post.ts', 'parseXlsx')
    has('apps/web/server/api/finance/bank-reconciliation/import.post.ts', 'parseCsv')
    const ui = read('apps/web/components/FinanceRealBankReconciliation.vue')
    has(
      'apps/web/components/FinanceRealBankReconciliation.vue',
      'Unreconciled difference',
    )
    has(
      'apps/web/components/FinanceRealBankReconciliation.vue',
      '/api/finance/bank-reconciliation/import',
    )
    has(
      'apps/web/components/FinanceRealBankReconciliation.vue',
      'Remittance paid next month (optional override)',
    )
  })

  it('builds weekly budget opening allocations carried across S1-S5 with over-budget zonal approval and Witness role', () => {
    has('apps/web/server/utils/finance-templates.ts', 'WEEKLY_BUDGET_HEADS')
    const heads =
      read('apps/web/server/utils/finance-templates.ts').match(/accountName: '/g) ?? []
    assert.equal(heads.length, 46)
    has(
      'apps/web/server/api/finance/weekly-budgets/index.post.ts',
      'finance_weekly_budgets',
    )
    has('apps/web/server/api/finance/weekly-budgets/requests.post.ts', 'over_budget')
    const patch = read(
      'apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts',
    )
    has(
      'apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts',
      "status: over ? 'pending_zonal' : 'approved'",
    )
    has(
      'apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts',
      "'branch_approve',",
    )
    has(
      'apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts',
      "'zonal_reject',",
    )
    has('apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts', "'witness',")
    has(
      'apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts',
      '!isZonalPastor && !isZoneTreasurer',
    )
    has(
      'apps/web/server/api/finance/weekly-budgets/requests/[id].patch.ts',
      'isZoneTreasurer',
    )
    has('apps/web/server/utils/position-modules.ts', "key: 'witness'")
    has(
      'apps/web/components/FinanceRealWeeklyBudget.vue',
      'Zonal Pastor or Zone Treasurer',
    )
    has('apps/web/components/FinanceRealWeeklyBudget.vue', 'Monthly opening budget')
  })

  it('builds weekly cash certificate daily worksheets and MTH schedule from current WECA formula', () => {
    has(
      'apps/web/server/api/finance/cash-certificates/index.get.ts',
      'CASH_CERT_DENOMINATIONS',
    )
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'formula_version')
    has(
      'apps/web/server/api/finance/cash-certificates/index.get.ts',
      'loadMonthlySummaries',
    )
    has('apps/web/server/api/finance/cash-certificates/index.get.ts', 'distribution')
    const ui = read('apps/web/components/FinanceRealCashCertificate.vue')
    has('apps/web/components/FinanceRealCashCertificate.vue', 'Daily Cash Worksheet')
    has(
      'apps/web/components/FinanceRealCashCertificate.vue',
      'Schedule of Weekly Remittances',
    )
    has(
      'apps/web/components/FinanceRealCashCertificate.vue',
      'template percentages are not',
    )
  })

  it('builds branch requisition links with resetable passcodes, account details upfront and Pastor-only approval', () => {
    has(
      'apps/web/server/api/finance/requisition-links/index.post.ts',
      'hashAttendancePin',
    )
    has(
      'apps/web/server/api/finance/requisition-links/index.post.ts',
      "action: z.enum(['ensure', 'reset'])",
    )
    has(
      'apps/web/server/api/finance/requisition-links/index.post.ts',
      'Branch Pastor, Treasurer or Area admin',
    )
    has('apps/web/server/api/public/requisition/[token].post.ts', 'verifyAttendancePin')
    has(
      'apps/web/server/api/public/requisition/[token].post.ts',
      'notifyBranchSubmission',
    )
    has('apps/web/server/api/public/requisition/[token].post.ts', 'account_name')
    const patch = read('apps/web/server/api/finance/requisitions/[id].patch.ts')
    has(
      'apps/web/server/api/finance/requisitions/[id].patch.ts',
      'Only the branch Pastor can approve or reject a requisition',
    )
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', 'over_budget: false')
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', 'included_in_budget')
    has('apps/web/pages/requisition/[token].vue', 'Account details (submitted upfront)')
    has('apps/web/pages/requisition/[token].vue', 'Submit to Branch Pastor')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Reset Passcode')
  })

  it('wires the new template pages into the Finance hub and menu', () => {
    const tabs = read('apps/web/components/FinanceHubTabs.vue')
    for (const key of ['weekly-budget', 'bank-reconciliation', 'requisitions']) {
      assert.ok(tabs.includes(`key: '${key}'`), `FinanceHubTabs has ${key}`)
    }
    assert.ok(tabs.includes('Weekly Remittances & Cash Certificate'))
    const page = read('apps/web/pages/finance/index.vue')
    for (const comp of [
      'FinanceRealWeeklyBudget',
      'FinanceRealWeeklySection',
      'FinanceRealBankReconciliation',
      'FinanceRealRequisitions',
    ]) {
      assert.ok(page.includes(`<${comp}`), `finance page renders ${comp}`)
    }
    has('apps/web/components/FinanceRealWeeklySection.vue', 'FinanceRealCashCertificate')
  })
})
