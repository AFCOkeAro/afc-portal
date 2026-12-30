/**
 * AFC-1476 Dec 2026 batch 135 contract:
 * - Income and departmental returns can carry an optional uploaded receipt
 *   (migration 0303 + guarded rollback + DB suite 217).
 * - Staff and organiser income forms/edits and the staff departmental-return
 *   form/edits upload through the existing finance receipt upload route and
 *   persist the returned directus_files id.
 * - Receipt streaming stays scoped: a file only opens when it is linked to an
 *   expense, income record or departmental return on that exact event.
 *
 * Run: node --test tests/web/dec2026-batch135-income-return-receipts.contract.mjs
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
    .replace(/\/\/.*\n?/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261230_0303_income_return_receipts.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261230_0303_income_return_receipts.down.sql'
const STAFF_PAGE = 'apps/web/pages/events/[id].vue'
const ORG_PAGE = 'apps/web/pages/organiser/events/[id].vue'

describe('income and departmental-return receipt columns (0303)', () => {
  it('adds nullable receipts, FK links, grants, metadata and guarded rollback', () => {
    assert.ok(exists(MIGRATION))
    const src = codeOf(MIGRATION)
    assert.match(src, /ALTER TABLE event_income[\s\S]*ADD COLUMN IF NOT EXISTS receipt uuid/)
    assert.match(
      src,
      /ALTER TABLE event_departmental_returns[\s\S]*ADD COLUMN IF NOT EXISTS receipt uuid/,
    )
    assert.match(src, /event_income_receipt_fkey/)
    assert.match(src, /event_departmental_returns_receipt_fkey/)
    assert.match(src, /REFERENCES directus_files\(id\) ON DELETE SET NULL/)
    assert.match(
      src,
      /GRANT SELECT \(receipt\), INSERT \(receipt\), UPDATE \(receipt\)[\s\S]*ON event_income TO directus_app/,
    )
    assert.match(
      src,
      /GRANT SELECT \(receipt\), INSERT \(receipt\), UPDATE \(receipt\)[\s\S]*ON event_departmental_returns TO directus_app/,
    )
    assert.match(src, /directus_fields/)
    assert.match(src, /directus_permissions/)

    assert.ok(exists(DOWN))
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back income\/return receipts/)
    assert.match(down, /DROP COLUMN IF EXISTS receipt/)
    assert.match(down, /DELETE FROM directus_fields/)
    assert.ok(exists('tests/db/217_income_return_receipts.sql'))
  })
})

describe('shared finance schemas carry receipt ids', () => {
  const schema = codeOf('packages/shared/src/schemas/expense.ts')
  it('validates and maps receipts on income and departmental-return payloads', () => {
    const income = schema.slice(
      schema.indexOf('export const incomeFormSchema'),
      schema.indexOf('export const SETTLEMENT_DESTINATIONS'),
    )
    const returns = schema.slice(
      schema.indexOf('export const departmentalReturnFormSchema'),
      schema.indexOf('export const allocationFormSchema'),
    )
    for (const block of [income, returns]) {
      assert.match(block, /receipt: editUuid\(\)/)
      assert.match(block, /receipt: form\.receipt \?\? null/)
    }
  })
})

describe('server routes read, create and update income/return receipts', () => {
  it('staff and organiser income reads and writes include receipt', () => {
    for (const rel of [
      'apps/web/server/api/events/[id]/income.get.ts',
      'apps/web/server/api/events/[id]/income/[incomeId].patch.ts',
      'apps/web/server/api/organiser/events/[id].get.ts',
      'apps/web/server/api/organiser/events/[id]/income/[incomeId].patch.ts',
    ]) {
      assert.match(codeOf(rel), /receipt/, rel)
    }
    for (const rel of [
      'apps/web/server/api/events/[id]/income.post.ts',
      'apps/web/server/api/events/[id]/departmental-returns.post.ts',
      'apps/web/server/api/events/[id]/departmental-returns.get.ts',
      'apps/web/server/api/events/[id]/departmental-returns/[returnId].patch.ts',
    ]) {
      assert.match(codeOf(rel), /incomeFormSchema|departmentalReturnFormSchema|receipt/, rel)
    }
  })

  it('staff and organiser receipt proxies authorise against linked records', () => {
    const staff = codeOf('apps/web/server/api/events/[id]/expenses/receipt.get.ts')
    assert.match(staff, /'event_expenses'/)
    assert.match(staff, /'event_income'/)
    assert.match(staff, /'event_departmental_returns'/)
    assert.match(staff, /filter: filters/)
    assert.match(staff, /receipt: \{ _eq: file \}/)
    assert.match(staff, /event: \{ _eq: id \}/)
    assert.match(staff, /That receipt is not on this event/)

    const organiser = codeOf(
      'apps/web/server/api/organiser/events/[id]/expenses/receipt.get.ts',
    )
    assert.match(organiser, /\/items\/event_expenses/)
    assert.match(organiser, /\/items\/event_income/)
    assert.match(organiser, /receipt: \{ _eq: file \}/)
    assert.match(organiser, /requireOrganiserArea\(access\.areas, 'budget'\)/)
  })
})

describe('staff and organiser workspaces upload and replace receipts', () => {
  it('staff income and departmental returns expose upload, view and replace', () => {
    const src = codeOf(STAFF_PAGE)
    assert.match(src, /pickIncomeReceipt/)
    assert.match(src, /pickIncomeEditReceipt/)
    assert.match(src, /pickDepartmentalReturnReceipt/)
    assert.match(src, /pickDepartmentalReturnEditReceipt/)
    assert.match(src, /replaceIncomeReceipt/)
    assert.match(src, /replaceDepartmentalReturnReceipt/)
    assert.match(src, /Attach income receipt/)
    assert.match(src, /Attach departmental return receipt/)
    assert.match(src, /Replace receipt \(optional\)/)
    assert.match(src, /receipt: uploaded\.data\.id/)
    assert.match(src, /\.\.\.\(receipt \? \{ receipt \} : \{\}\)/)
    assert.match(src, /receipt: form\.receipt|departmentalReturnFormSchema/)
  })

  it('organiser income create/edit/table support receipts', () => {
    const src = codeOf(ORG_PAGE)
    assert.match(src, /interface OrgIncome \{[\s\S]*receipt\?: string \| null/)
    assert.match(src, /pickIncomeReceipt/)
    assert.match(src, /pickIncomeEditReceipt/)
    assert.match(src, /replaceIncomeReceipt/)
    assert.match(src, /Attach income receipt/)
    assert.match(src, /Receipt \(optional\)/)
    assert.match(src, /receipt: uploaded\.data\.id/)
    assert.match(src, /organiser\/events\/\$\{id\}\/expenses\/receipt\?file=\$\{row\.receipt\}/)
  })
})
