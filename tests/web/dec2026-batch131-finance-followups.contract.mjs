/**
 * AFC-1476 Dec 2026 batch 131 contract:
 * - Excess retirements can carry a budget category (migration 0298).
 * - Staff Expenses tab shows dedicated Income and Retired excess sections
 *   (including who retired and the category) outside the pop-ups.
 * - Record income modal is wider and income/retirement rows are no longer
 *   squeezed inside the modal.
 * - Funding/settlement labels say Youth Department.
 * - Finance report PDF uses PDF-safe ASCII text and byte-accurate offsets.
 * - All changes ship with DB suite 212 and the guarded 0298 rollback.
 *
 * Run: node --test tests/web/dec2026-batch131-finance-followups.contract.mjs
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
  'services/directus/schema/migrations/20261230_0298_event_settlement_category.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261230_0298_event_settlement_category.down.sql'
const STAFF_PAGE = 'apps/web/pages/events/[id].vue'
const ORG_PAGE = 'apps/web/pages/organiser/events/[id].vue'
const REPORT = 'apps/web/server/api/events/[id]/finance-report.get.ts'

describe('settlement budget category (0298)', () => {
  it('adds the nullable category_key column, grants and metadata', () => {
    assert.ok(exists(MIGRATION))
    const src = codeOf(MIGRATION)
    assert.match(src, /ADD COLUMN IF NOT EXISTS category_key text/)
    assert.match(src, /GRANT SELECT \(category_key\)/)
    assert.match(src, /INSERT \(category_key\)/)
    assert.match(src, /UPDATE \(category_key\)/)
    assert.match(src, /ON event_settlements TO directus_app/)
    assert.match(src, /directus_fields/)
  })

  it('ships the guarded rollback, DB suite and API wiring', () => {
    assert.ok(exists(DOWN))
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back event_settlements\.category_key/)
    assert.match(down, /DROP COLUMN IF EXISTS category_key/)
    assert.ok(exists('tests/db/212_event_settlement_category.sql'))

    const schema = codeOf('packages/shared/src/schemas/expense.ts')
    assert.match(schema, /category_key: z\s*\n?\s*\.union/)
    assert.match(schema, /category_key: form\.category_key \?\? null/)

    const getter = codeOf('apps/web/server/api/events/[id]/settlements.get.ts')
    assert.match(getter, /'category_key'/)

    const post = codeOf('apps/web/server/api/events/[id]/settlements.post.ts')
    assert.match(post, /requireActiveCategory/)
    assert.match(post, /parsed\.data\.category_key/)

    const patch = codeOf(
      'apps/web/server/api/events/[id]/settlements/[settlementId].patch.ts',
    )
    assert.match(patch, /'category_key'/)
    assert.match(patch, /requireActiveCategory/)
    assert.match(patch, /category_key: form\.category_key \?\? null/)

    const report = codeOf(REPORT)
    assert.match(report, /'category_key'/)
    assert.match(report, /header: \['Date', 'Retired to', 'Category'/)
  })
})

describe('staff Expenses tab sections and modal sizing', () => {
  const src = codeOf(STAFF_PAGE)

  it('shows visible Income and Retired excess cards with by-whom and category', () => {
    assert.match(src, /id="income-ledger"/)
    assert.match(src, /id="retired-excess-ledger"/)
    assert.match(src, /<h3 class="text-sm font-semibold">Income<\/h3>/)
    assert.match(src, /<h3 class="text-sm font-semibold">Retired excess<\/h3>/)
    assert.match(src, /<th class="px-2 py-2 font-medium">By whom<\/th>/)
    assert.match(src, /<th class="px-2 py-2 font-medium">Category<\/th>/)
    assert.match(src, /settlementCategoryLabel\(row\)/)
    assert.match(src, /transaction_by_name \|\| row\.recorded_by_name/)
  })

  it('does not duplicate the ledgers inside the create modals', () => {
    assert.doesNotMatch(src, /v-if="incomes\.length > 0"/)
    assert.doesNotMatch(src, /v-if="settlements\.length > 0"/)
  })

  it('widens the Record income pop-up and adds settlement category selects', () => {
    assert.match(
      src,
      /v-model:open="showIncomeForm"[\s\S]{0,200}:ui="\{ content: 'max-w-3xl' \}"/,
    )
    assert.match(src, /settlementCategoryOptions/)
    assert.match(src, /v-model="settlementForm\.category_key"/)
    assert.match(src, /v-model="settlementEditForm\.category_key"/)
    assert.match(src, /label="Budget category \(optional\)"/)
    assert.match(src, /category_key: settlementForm\.value\.category_key \|\| null/)
    assert.match(src, /category_key: settlementEditForm\.value\.category_key \|\| null/)
  })

  it('also widens the organiser Record income modal', () => {
    const org = codeOf(ORG_PAGE)
    assert.match(
      org,
      /v-model:open="showIncomeModal"[\s\S]{0,200}:ui="\{ content: 'max-w-2xl' \}"/,
    )
  })
})

describe('Youth Department wording', () => {
  it('uses Youth Department in shared labels and staff UI', () => {
    const schema = codeOf('packages/shared/src/schemas/expense.ts')
    assert.doesNotMatch(schema, /youth_group: 'Youth group'/)
    assert.match(schema, /youth_group: 'Youth Department'/)
    const staff = codeOf(STAFF_PAGE)
    assert.doesNotMatch(staff, /label: 'Youth group'/)
    assert.match(staff, /label: 'Youth Department'/)
    assert.match(staff, /released by the youth department/)
  })
})

describe('Departmental return income source (0299)', () => {
  it('adds the source to the shared vocabulary and widens both DB checks', () => {
    assert.ok(
      exists(
        'services/directus/schema/migrations/20261230_0299_event_departmental_return_source.sql',
      ),
    )
    assert.ok(
      exists(
        'services/directus/schema/migrations/rollback/20261230_0299_event_departmental_return_source.down.sql',
      ),
    )
    assert.ok(exists('tests/db/213_event_departmental_return.sql'))
    const schema = codeOf('packages/shared/src/schemas/expense.ts')
    assert.match(schema, /'departmental_return'/)
    assert.match(schema, /departmental_return: 'Departmental return'/)
    const migration = codeOf(
      'services/directus/schema/migrations/20261230_0299_event_departmental_return_source.sql',
    )
    assert.match(migration, /event_income_source_check/)
    assert.match(migration, /event_expenses_funding_source_check/)
    assert.match(migration, /'departmental_return'/)
    const staff = codeOf(STAFF_PAGE)
    assert.match(staff, /EXPENSE_FUNDING_SOURCE_LABELS/)
    assert.match(staff, /expenseFundingOptions/)
  })
})

describe('finance report PDF safety', () => {
  const src = codeOf(REPORT)

  it('normalises non-ASCII text before writing PDF strings', () => {
    assert.match(src, /function pdfSafe/)
    assert.match(src, /replace\(\/\[\\u2010-\\u2015\]\/g, '-'\)/)
    assert.match(src, /replace\(\/\[\^\\x20-\\x7E\]\/g, '\?'\)/)
    assert.match(src, /pdfSafe\(line\)/)
  })
})
