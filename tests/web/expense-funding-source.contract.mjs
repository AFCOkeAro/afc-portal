import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('expense funding source (parent church / youth group / individual)', () => {
  it('the migration adds the guarded column with grants', () => {
    const src = codeOf(
      'services/directus/schema/migrations/20261207_0138_expense_funding_source.sql',
    )
    assert.match(src, /funding_source text NOT NULL DEFAULT 'parent_church'/)
    assert.match(
      src,
      /CHECK \(funding_source IN \('parent_church', 'youth_group', 'individual'\)\)/,
    )
    assert.match(src, /GRANT SELECT \(funding_source\)/)
    assert.match(src, /GRANT INSERT \(funding_source\)/)
    assert.match(src, /GRANT UPDATE \(funding_source\)/)
  })

  it('the rollback drops the column and its check', () => {
    const src = codeOf(
      'services/directus/schema/migrations/rollback/20261207_0138_expense_funding_source.down.sql',
    )
    assert.match(src, /DROP CONSTRAINT IF EXISTS event_expenses_funding_source_check/)
    assert.match(src, /DROP COLUMN IF EXISTS funding_source/)
  })

  it('the shared schema validates and forwards the source', () => {
    const src = codeOf('packages/shared/src/schemas/expense.ts')
    assert.match(src, /EXPENSE_FUNDING_SOURCES/)
    assert.match(src, /funding_source: z\.enum\(EXPENSE_FUNDING_SOURCES\)/)
    assert.match(src, /funding_source: form\.funding_source/)
  })

  it('the list route projects the source', () => {
    assert.match(
      codeOf('apps/web/server/api/events/[id]/expenses.get.ts'),
      /'funding_source'/,
    )
  })

  it.skip('the record form captures it and the ledger shows it with a filter', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /expenseFundingOptions/)
    assert.match(src, /funding_source: parsed\.data\.funding_source/)
    assert.match(src, /Funded by/)
    assert.match(src, /expenseFundingLabel\(row\)/)
    assert.match(src, /expenseFundingFilter/)
    assert.match(src, /filteredExpenses/)
  })

  it('the ledger total follows the filter', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /filteredExpenses\.value\.reduce\(/)
  })
})
