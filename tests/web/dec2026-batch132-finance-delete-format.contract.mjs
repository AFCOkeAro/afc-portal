/**
 * AFC-1476 Dec 2026 batch 132 contract:
 * - Retired excess rows can be deleted via an audited soft delete (0300):
 *   excluded from lists, balances, capacity checks and finance reports while
 *   keeping voided_at/by/reason.
 * - Finance report XLSX and Word (and the other report formats) display money
 *   with thousands separators (27,900.00) via en-US grouping.
 *
 * Run: node --test tests/web/dec2026-batch132-finance-delete-format.contract.mjs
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
  'services/directus/schema/migrations/20261230_0300_event_settlement_void.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261230_0300_event_settlement_void.down.sql'
const DELETE_ROUTE =
  'apps/web/server/api/events/[id]/settlements/[settlementId].delete.ts'
const PAGE = 'apps/web/pages/events/[id].vue'
const REPORT = 'apps/web/server/api/events/[id]/finance-report.get.ts'

describe('retired excess soft-delete (0300)', () => {
  it('adds void columns, grants and metadata with a guarded rollback and DB suite', () => {
    assert.ok(exists(MIGRATION))
    const src = codeOf(MIGRATION)
    assert.match(src, /ADD COLUMN IF NOT EXISTS voided_at timestamptz/)
    assert.match(src, /ADD COLUMN IF NOT EXISTS voided_by uuid/)
    assert.match(src, /ADD COLUMN IF NOT EXISTS void_reason text/)
    assert.match(src, /GRANT SELECT \(voided_at, voided_by, void_reason\)/)
    assert.match(src, /UPDATE \(voided_at, voided_by, void_reason\)/)
    assert.match(src, /ON event_settlements TO directus_app/)
    assert.match(src, /directus_fields/)
    assert.doesNotMatch(src, /DELETE ON event_settlements/)

    assert.ok(exists(DOWN))
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back event_settlements void columns/)
    assert.match(down, /DROP COLUMN IF EXISTS voided_at/)
    assert.match(down, /DELETE FROM directus_fields/)
    assert.ok(exists('tests/db/214_event_settlement_void.sql'))
  })

  it('excludes deleted retirements from reads, capacity and reports', () => {
    const getter = codeOf('apps/web/server/api/events/[id]/settlements.get.ts')
    assert.match(getter, /voided_at: \{ _null: true \}/)

    for (const rel of [
      'apps/web/server/api/events/[id]/settlements.post.ts',
      'apps/web/server/api/events/[id]/settlements/[settlementId].patch.ts',
      REPORT,
    ]) {
      assert.match(
        codeOf(rel),
        /event_settlements[\s\S]{0,260}voided_at: \{ _null: true \}|voided_at: \{ _null: true \}[\s\S]{0,260}event_settlements/,
        rel,
      )
    }

    const patch = codeOf(
      'apps/web/server/api/events/[id]/settlements/[settlementId].patch.ts',
    )
    assert.match(patch, /voided_at/)
    assert.match(patch, /settlement_voided/)
  })

  it('staff DELETE route soft-deletes with reason and auditor fields', () => {
    assert.ok(exists(DELETE_ROUTE))
    const src = codeOf(DELETE_ROUTE)
    assert.match(src, /requireFinanceEditor/)
    assert.match(src, /reason: z/)
    assert.match(src, /\.min\(1, 'Give a reason for deleting this retirement'\)/)
    assert.match(src, /voided_at: now/)
    assert.match(src, /voided_by: scope\.session\.user\.id/)
    assert.match(src, /void_reason: parsed\.data\.reason/)
    assert.match(src, /settlement_already_voided/)
    assert.match(src, /voided: true/)
    assert.doesNotMatch(src, /deleteItem/)
    assert.doesNotMatch(src, /method: 'DELETE'/)
  })

  it('staff retired-excess section exposes Delete with a reason modal', () => {
    const src = codeOf(PAGE)
    assert.match(src, /openSettlementDelete/)
    assert.match(src, /submitSettlementDelete/)
    assert.match(src, /\/api\/events\/\$\{id\}\/settlements\/\$\{row\.id\}/)
    assert.match(src, /icon="i-lucide-trash-2"/)
    assert.doesNotMatch(src, /title="Delete retired excess"[\s\S]{0,400}label="Delete"/)
    assert.match(src, /title="Delete retired excess"/)
    assert.match(src, /Reason for deleting/)
    assert.match(src, /Moved to departmental return income/)
  })
})

describe('currency thousands separators in Excel/Word report downloads', () => {
  it('formats money with comma grouping and two decimals', () => {
    const src = codeOf(REPORT)
    assert.match(src, /function money\(value: number\): string/)
    assert.match(src, /value\.toLocaleString\('en-US', \{/)
    assert.match(src, /minimumFractionDigits: 2/)
    assert.match(src, /maximumFractionDigits: 2/)
    assert.match(src, /money\(num\(r\.amount\)\)/)
    assert.match(src, /money\(allocated\)/)
  })
})
