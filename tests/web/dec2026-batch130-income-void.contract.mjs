/**
 * AFC-1476 Dec 2026 batch 130 contract:
 * - Deleting an event income row is an audited soft void: the row stays in
 *   event_income with voided_at / voided_by / void_reason.
 * - Active reads, totals, finance reports and settlement capacity ignore
 *   voided rows.
 * - Staff and organiser workspaces expose a Void action with a required reason;
 *   both DELETE routes are gated to finance/budget writers and never hard-delete.
 * - Migration 0297 adds the columns/grants/metadata with a guarded rollback.
 *
 * Run: node --test tests/web/dec2026-batch130-income-void.contract.mjs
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
  'services/directus/schema/migrations/20261230_0297_event_income_void.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261230_0297_event_income_void.down.sql'
const STAFF_DELETE = 'apps/web/server/api/events/[id]/income/[incomeId].delete.ts'
const ORG_DELETE = 'apps/web/server/api/organiser/events/[id]/income/[incomeId].delete.ts'
const STAFF_PAGE = 'apps/web/pages/events/[id].vue'
const ORG_PAGE = 'apps/web/pages/organiser/events/[id].vue'

describe('migration 0297: income soft-void columns', () => {
  it('adds void columns, grants update and Directus metadata', () => {
    assert.ok(exists(MIGRATION))
    const src = codeOf(MIGRATION)
    assert.match(src, /ADD COLUMN IF NOT EXISTS voided_at timestamptz/)
    assert.match(src, /ADD COLUMN IF NOT EXISTS voided_by uuid/)
    assert.match(src, /ADD COLUMN IF NOT EXISTS void_reason text/)
    assert.match(src, /GRANT SELECT \(voided_at, voided_by, void_reason\)/)
    assert.match(src, /UPDATE \(voided_at, voided_by, void_reason\)/)
    assert.match(src, /ON event_income TO directus_app/)
    assert.match(src, /directus_fields/)
    assert.doesNotMatch(src, /DELETE ON event_income/)
  })

  it('ships a rollback that refuses while voided rows exist and cleans metadata', () => {
    assert.ok(exists(DOWN))
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back event_income void columns/)
    assert.match(down, /DROP COLUMN IF EXISTS voided_at/)
    assert.match(down, /DROP COLUMN IF EXISTS voided_by/)
    assert.match(down, /DROP COLUMN IF EXISTS void_reason/)
    assert.match(down, /DELETE FROM directus_fields/)
  })

  it('adds a DB suite', () => {
    assert.ok(exists('tests/db/211_event_income_void.sql'))
  })
})

describe('active ledgers exclude voided income', () => {
  it('staff income GET filters voided_at IS NULL', () => {
    const src = codeOf('apps/web/server/api/events/[id]/income.get.ts')
    assert.match(src, /voided_at: \{ _null: true \}/)
  })

  it('finance report, settlement capacity and organiser finance ignore voided income', () => {
    for (const rel of [
      'apps/web/server/api/events/[id]/finance-report.get.ts',
      'apps/web/server/api/events/[id]/settlements.post.ts',
      'apps/web/server/api/events/[id]/settlements/[settlementId].patch.ts',
    ]) {
      assert.match(codeOf(rel), /voided_at: \{ _null: true \}/, rel)
    }
    const organiser = codeOf('apps/web/server/api/organiser/events/[id].get.ts')
    assert.match(organiser, /voided_at: \{ _null: true \}/)
  })

  it('editing a voided income row is refused in both workspaces', () => {
    for (const rel of [
      'apps/web/server/api/events/[id]/income/[incomeId].patch.ts',
      'apps/web/server/api/organiser/events/[id]/income/[incomeId].patch.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /voided_at/, rel)
      assert.match(src, /income_voided/, rel)
    }
  })
})

describe('audited DELETE routes soft-void income', () => {
  it('staff DELETE requires a reason, records auditor fields and never hard-deletes', () => {
    assert.ok(exists(STAFF_DELETE))
    const src = codeOf(STAFF_DELETE)
    assert.match(src, /requireFinanceEditor/)
    assert.match(src, /reason: z/)
    assert.match(src, /\.min\(1, 'Give a reason for voiding this income'\)/)
    assert.match(src, /voided_at: now/)
    assert.match(src, /voided_by: scope\.session\.user\.id/)
    assert.match(src, /void_reason: parsed\.data\.reason/)
    assert.match(src, /income_already_voided/)
    assert.match(src, /voided: true/)
    assert.doesNotMatch(src, /deleteItem/)
    assert.doesNotMatch(src, /method: 'DELETE'/)
  })

  it('organiser DELETE requires writable budget access and the same audit fields', () => {
    assert.ok(exists(ORG_DELETE))
    const src = codeOf(ORG_DELETE)
    assert.match(src, /requireOrganiserArea\(access\.areas, 'budget', access\.readOnly\)/)
    assert.match(src, /reason: z/)
    assert.match(src, /voided_at: now/)
    assert.match(src, /voided_by: access\.context\.userId/)
    assert.match(src, /void_reason: parsed\.data\.reason/)
    assert.match(src, /\/items\/event_income\/\$\{incomeId\}/)
    assert.doesNotMatch(src, /deleteItem/)
    assert.doesNotMatch(src, /method: 'DELETE'/)
  })
})

describe('UI Void income actions', () => {
  it('staff income list exposes a Void action and reason modal', () => {
    const src = codeOf(STAFF_PAGE)
    assert.match(src, /openIncomeVoid/)
    assert.match(src, /submitIncomeVoid/)
    assert.match(src, /\/api\/events\/\$\{id\}\/income\/\$\{row\.id\}/)
    assert.match(src, /icon="i-lucide-trash-2"/)
    assert.doesNotMatch(src, /label="Void"/)
    assert.match(src, /title="Void income"/)
    assert.match(src, /Reason for voiding/)
  })

  it('organiser income table exposes Void and reason modal', () => {
    const src = codeOf(ORG_PAGE)
    assert.match(src, /openIncomeVoid/)
    assert.match(src, /saveIncomeVoid/)
    assert.match(src, /\/api\/organiser\/events\/\$\{id\}\/income\/\$\{row\.id\}/)
    assert.match(src, /icon="i-lucide-trash-2"/)
    assert.doesNotMatch(src, /label="Void"/)
    assert.match(src, /title="Void income"/)
    assert.match(src, /Reason for voiding/)
  })
})
