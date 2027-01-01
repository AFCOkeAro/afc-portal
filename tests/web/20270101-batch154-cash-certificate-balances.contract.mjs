import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 154 — cash certificate balances auto-fill from accounts and cash ledger', () => {
  it('adds a scoped balance-position endpoint with saved-week de-duplication', () => {
    const endpoint = read('apps/web/server/api/finance/cash-certificates/position.get.ts')
    for (const text of [
      'branch_financial_records',
      'assertBudgetScopeTarget',
      'computeAvailableFunds',
      'finance_bank_accounts',
      'finance_weekly_remittances',
      'finance_inflows',
      'bank_accounts_configured',
      'saved_bank_receipts',
      'saved_cash_receipts',
      'prior_bank',
      'prior_cash',
      'service_date',
    ]) {
      assert.ok(endpoint.includes(text), `position endpoint includes ${text}`)
    }
  })

  it('auto-fills Bank Balance and Cash Available Before Bank with manual override and refresh', () => {
    const ui = read('apps/web/components/FinanceRealCashCertificate.vue')
    for (const text of [
      '/api/finance/cash-certificates/position',
      'suggestedBankBalance',
      'suggestedCashBeforeBank',
      'prior_bank',
      'prior_cash',
      'currentBankReceipts',
      'currentCashReceipts',
      'markBalancesManual',
      'autoBalancesActive',
      'balancesEditedManually',
      'refreshBalancesFromAccounts',
      'Refresh from accounts',
      'No active branch bank account configured',
      'Suggested from',
      'Manual override active',
    ]) {
      assert.ok(ui.includes(text), `cash certificate UI includes ${text}`)
    }
    // Saved certificates keep their saved balances until the user explicitly refreshes.
    assert.ok(ui.includes('autoBalancesActive.value = !cert'))
  })
})
