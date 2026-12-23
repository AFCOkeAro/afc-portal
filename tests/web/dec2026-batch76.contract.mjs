/**
 * Batch 76 contract — Outreach & AVS:
 * - Visiting days multi-select buttons, locations table with edit/delete/status.
 * - New school categories (primary & secondary, nursery & primary, nursery only).
 * - AVS quarterly report metrics + narrative save.
 * - Dashboard secretary-role-vs-branch-total comparison.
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
    .replace(/\/\/.*/g, '')
const sqlOf = (rel) =>
  codeOf(rel)
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')

const MIGRATION_270 =
  'services/directus/schema/migrations/20261223_0270_outreach_locations_status_and_categories.sql'
const DOWN_270 =
  'services/directus/schema/migrations/rollback/20261223_0270_outreach_locations_status_and_categories.down.sql'
const MIGRATION_271 =
  'services/directus/schema/migrations/20261223_0271_avs_quarterly_reports.sql'
const DOWN_271 =
  'services/directus/schema/migrations/rollback/20261223_0271_avs_quarterly_reports.down.sql'

describe('batch 76 — outreach locations schema (0270)', () => {
  it('adds status lifecycle and new categories with rollback', () => {
    assert.ok(existsSync(path.join(root, MIGRATION_270)))
    assert.ok(existsSync(path.join(root, DOWN_270)))
    const src = sqlOf(MIGRATION_270)
    assert.match(src, /ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'/)
    assert.match(src, /primary_secondary/)
    assert.match(src, /nursery_primary/)
    assert.match(src, /nursery_only/)
    assert.match(src, /GRANT SELECT \(status\), INSERT \(status\), UPDATE \(status\)/)
    const down = sqlOf(DOWN_270)
    assert.match(down, /refusing to roll back outreach categories/)
    assert.match(down, /DROP COLUMN IF EXISTS status/)
  })

  it('shared category labels, statuses and visiting-day set cover the new fields', () => {
    const shared = codeOf('packages/shared/src/schemas/operations.ts')
    for (const token of [
      'primary_secondary',
      'nursery_primary',
      'nursery_only',
      'OUTREACH_LOCATION_STATUSES',
      'OUTREACH_VISITING_DAYS',
      'OUTREACH_LOCATION_CATEGORY_LABELS',
    ]) {
      assert.match(shared, new RegExp(token))
    }
  })

  it('location routes read/write status and list meta for dashboard counts', () => {
    const list = codeOf('apps/web/server/api/outreach-locations/index.get.ts')
    assert.match(list, /'status'/)
    assert.match(list, /query\.status/)
    assert.match(list, /meta: result\.meta/)
    assert.match(codeOf('apps/web/server/api/outreach-locations/index.post.ts'), /status: form\.status/)
    const patch = codeOf('apps/web/server/api/outreach-locations/[id].patch.ts')
    assert.match(patch, /form\.status/)
    assert.match(patch, /resolveBranch\(scope, form\.branch\)/)
  })
})

describe('batch 76 — AVS page: table, day buttons, status actions, quarterly report', () => {
  const page = codeOf('apps/web/pages/avs.vue')

  it('renders a locations data table with edit, delete and status actions', () => {
    assert.match(page, /<table/)
    assert.match(page, /openEditLocation/)
    assert.match(page, /deleteLocation/)
    assert.match(page, /toggleLocationStatus/)
    assert.match(page, /LocationForm|locationForm/)
    assert.match(page, /statusFilter/)
  })

  it('uses visiting-day multi-select buttons instead of free text', () => {
    assert.match(page, /OUTREACH_VISITING_DAYS/)
    assert.match(page, /toggleVisitDay/)
    assert.match(page, /toggleVisitDay\(day\)/)
    assert.match(page, /aria-pressed/)
    assert.match(page, /visiting_days\.join\(', '\)/)
  })

  it('adds the quarterly report tab and narrative save', () => {
    assert.match(page, /Quarterly Report/)
    assert.match(page, /\/api\/reports\/avs-quarterly/)
    assert.match(page, /saveQuarterly/)
    assert.match(page, /victory_testimony/)
    assert.match(page, /schools_with_secretaries/)
    assert.match(page, /Sunday School teachers/)
    assert.match(page, /Secretaries \(AVS members\)/)
  })
})

describe('batch 76 — AVS quarterly report + dashboard comparison backend', () => {
  it('ships the narrative table migration/rollback', () => {
    assert.ok(existsSync(path.join(root, MIGRATION_271)))
    assert.ok(existsSync(path.join(root, DOWN_271)))
    const src = sqlOf(MIGRATION_271)
    assert.match(src, /CREATE TABLE IF NOT EXISTS avs_quarterly_reports/)
    assert.match(src, /CONSTRAINT avs_quarterly_reports_scope_period_key UNIQUE/)
    assert.match(src, /challenges/)
    assert.match(src, /victory_testimony/)
    assert.match(sqlOf(DOWN_271), /refusing to roll back AVS quarterly reports/)
  })

  it('builder computes all quarterly metrics and comparison rows', () => {
    const util = codeOf('apps/web/server/utils/avs-reports.ts')
    assert.match(util, /buildAvsQuarterlyReport/)
    assert.match(util, /new_schools_centres/)
    assert.match(util, /minister_count/)
    assert.match(util, /new_secretaries/)
    assert.match(util, /sunday_school_teachers/)
    assert.match(util, /secretaries_avs_members/)
    assert.match(util, /active_secretaries/)
    assert.match(util, /schools_with_secretaries/)
    assert.match(util, /buildAvsDashboard/)
    assert.match(util, /secretary_ministers/)
    assert.match(util, /secretary_teachers/)
    assert.match(util, /secretary_avs/)
    for (const route of [
      'apps/web/server/api/reports/avs-dashboard.get.ts',
      'apps/web/server/api/reports/avs-quarterly.get.ts',
      'apps/web/server/api/reports/avs-quarterly.post.ts',
    ]) {
      assert.ok(existsSync(path.join(root, route)), route)
    }
  })

  it('outreach dashboard displays the secretary vs actual branch comparison', () => {
    const page = codeOf('apps/web/pages/outreach/dashboard.vue')
    assert.match(page, /\/api\/reports\/avs-dashboard/)
    assert.match(page, /Ministers \(sec \/ actual\)/)
    assert.match(page, /Teachers \(sec \/ actual\)/)
    assert.match(page, /AVS \(sec \/ actual\)/)
    assert.match(page, /comparison\.totals/)
  })
})
