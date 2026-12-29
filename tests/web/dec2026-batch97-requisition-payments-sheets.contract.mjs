import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 97 — requisition funding, sheet headers and area profile names', () => {
  it('adds requisition part-payment schema with guarded rollback', () => {
    const up = read(
      'services/directus/schema/migrations/20261224_0288_requisition_part_payments.sql',
    )
    has(
      'services/directus/schema/migrations/20261224_0288_requisition_part_payments.sql',
      'paid_amount',
    )
    has(
      'services/directus/schema/migrations/20261224_0288_requisition_part_payments.sql',
      'payment_history',
    )
    has(
      'services/directus/schema/migrations/20261224_0288_requisition_part_payments.sql',
      'part_paid',
    )
    const down = read(
      'services/directus/schema/migrations/rollback/20261224_0288_requisition_part_payments.down.sql',
    )
    has(
      'services/directus/schema/migrations/rollback/20261224_0288_requisition_part_payments.down.sql',
      'refusing to roll back 0288',
    )
    assert.ok(existsSync(path.join(root, 'tests/db/208_requisition_part_payments.sql')))
  })

  it('supports approved awaiting funding, part payment balances and branch-Pastor-final approval', () => {
    const patch = read('apps/web/server/api/finance/requisitions/[id].patch.ts')
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', "'part_pay'")
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', 'paid_amount')
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', 'payment_history')
    has(
      'apps/web/server/api/finance/requisitions/[id].patch.ts',
      "nextStatus = balanceDue <= 0.001 ? 'paid' : 'part_paid'",
    )
    has(
      'apps/web/server/api/finance/requisitions/[id].patch.ts',
      'Branch Pastor approval is the final approval for a requisition.',
    )
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', "status: 'approved'")
    has(
      'apps/web/server/api/finance/requisitions/[id].patch.ts',
      'approved_amount: balanceDue',
    )
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', 'over_budget: false')
    has('apps/web/server/api/finance/requisitions/[id].patch.ts', 'form.account')
    has('apps/web/server/api/finance/requisitions/index.get.ts', 'balance_due')
    has('apps/web/server/api/finance/requisitions/index.get.ts', 'payment_history')
    const ui = read('apps/web/components/FinanceRealRequisitions.vue')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Approved — Awaiting Funding')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Part Paid — Balance Pending')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Record Part Payment')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Mark Fully Paid')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Chart Account Head')
    has('apps/web/components/FinanceRealRequisitions.vue', '/api/finance/chart')
    has('apps/web/components/FinanceRealRequisitions.vue', 'Balance Due')
  })

  it('resolves Area name, Overseer and Treasurer from the area church profile', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/server/utils/finance-profile.ts')))
    const profile = read('apps/web/server/utils/finance-profile.ts')
    has('apps/web/server/utils/finance-profile.ts', 'loadFinanceAreaProfile')
    has('apps/web/server/utils/finance-profile.ts', '/items/areas')
    has('apps/web/server/utils/finance-profile.ts', 'overseer')
    has('apps/web/server/utils/finance-profile.ts', '/items/leadership_positions')
    has('apps/web/server/utils/finance-profile.ts', '/items/leadership_appointments')
    has('apps/web/server/utils/finance-profile.ts', "key: { _eq: 'treasurer' }")
    has('apps/web/server/utils/finance-profile.ts', "replace(/\\s+Area$/i, '')")
    has('apps/web/server/utils/finance-profile.ts', 'Lagos North')
  })

  it('formats monthly summary without underscores, full-line boxed summary and profile names', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '`AREA: ${String(displayArea).toUpperCase()}`',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      '`MONTH: ${monthName(month).toUpperCase()}`',
    )
    has('apps/web/server/utils/finance-xlsx.ts', '`YEAR: ${year}`')
    assert.ok(!xlsx.includes('AREA____'))
    assert.ok(!xlsx.includes('MONTH____'))
    assert.ok(!xlsx.includes('YEAR___'))
    assert.ok(!xlsx.includes('Nosa Uwoghiren'))
    assert.ok(!xlsx.includes('Samuel Amusan'))
    has('apps/web/server/utils/finance-xlsx.ts', 'pushSummaryLine')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'merges.push(`A${rowNumber}:D${rowNumber}`)',
    )
    has('apps/web/server/utils/finance-xlsx.ts', 'options.overseerName')
    has('apps/web/server/utils/finance-xlsx.ts', 'options.treasurerName')
    const exp = read(
      'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
    )
    has(
      'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
      'loadFinanceAreaProfile',
    )
    has(
      'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
      'overseerName: profile.overseerName',
    )
    has(
      'apps/web/server/api/finance/monthly-summaries/export-summary.xlsx.get.ts',
      'treasurerName: profile.treasurerName',
    )
  })

  it('shows Lagos North area and portal branch bank details on financial statements', () => {
    const xlsx = read('apps/web/server/utils/finance-xlsx.ts')
    has('apps/web/server/utils/finance-xlsx.ts', 'function cleanAreaName')
    has('apps/web/server/utils/finance-xlsx.ts', 'branchAreaName: areaDisplay')
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'configuredAccounts = summary.bank_accounts',
    )
    has(
      'apps/web/server/utils/finance-xlsx.ts',
      'No branch bank account details configured in the portal',
    )
    const exp = read('apps/web/server/api/finance/monthly-summaries/export.xlsx.get.ts')
    has(
      'apps/web/server/api/finance/monthly-summaries/export.xlsx.get.ts',
      'loadFinanceAreaProfile',
    )
    has(
      'apps/web/server/api/finance/monthly-summaries/export.xlsx.get.ts',
      'areaName: profile.areaName',
    )
    has(
      'apps/web/server/utils/finance-summary.ts',
      'adminFetch<{ data: Array<Record<string, unknown>> }>',
    )
    has('apps/web/server/utils/finance-summary.ts', '/items/finance_bank_accounts')
  })
})
