import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 159 — branch growth targets, printable report and weekly digest', () => {
  it('ships the growth_targets collection, grants, policy plan and DB test', () => {
    const migration = read(
      'services/directus/schema/migrations/20270101_0316_growth_targets.sql',
    )
    for (const text of [
      'CREATE TABLE IF NOT EXISTS growth_targets',
      'growth_targets_branch_year_unique',
      'attendance_target',
      'newcomers_target',
      'blessings_target',
      'special_program_attendance_target',
      'GRANT SELECT, INSERT, UPDATE, DELETE ON growth_targets TO directus_app',
      'INSERT INTO directus_collections',
      'INSERT INTO directus_fields',
      'INSERT INTO directus_permissions',
    ]) {
      assert.ok(migration.includes(text), `migration includes ${text}`)
    }
    existsSyncCheck(
      'services/directus/schema/migrations/rollback/20270101_0316_growth_targets.down.sql',
    )
    has(
      'services/directus/schema/migrations/rollback/20270101_0316_growth_targets.down.sql',
      'DROP TABLE IF EXISTS growth_targets',
    )
    has('tests/db/219_growth_targets.sql', 'growth_targets')
    has('packages/shared/src/collections.ts', "growthTargets: 'growth_targets'")
    has('packages/shared/src/role-matrix.ts', '[COLLECTIONS.growthTargets]')
    has('packages/shared/src/schemas/growth-targets.ts', 'growthTargetSchema')
    has('packages/shared/src/index.ts', "export * from './schemas/growth-targets'")
  })

  it('adds per-branch target variance and cache to the growth report + workbook', () => {
    const util = read('apps/web/server/utils/church-growth.ts')
    for (const text of [
      'GrowthBranchTargetComparison',
      'GrowthTargetRecord',
      'targetsByYear',
      'targetComparisons',
      'capabilities',
      'canManageTargets',
      'canSendDigest',
      'loadGrowthTargets',
      'clearChurchGrowthCache',
      'GROWTH_CACHE_TTL_MS',
      'growthReportCache',
    ]) {
      assert.ok(util.includes(text), `growth util includes ${text}`)
    }
    const targets = read('apps/web/server/utils/growth-targets.ts')
    for (const text of [
      'buildTargetComparison',
      'loadGrowthTargets',
      'loadScopeBranchRows',
      'requireGrowthBranchInScope',
      'achievement_pct',
      'attendance_variance',
      'special_program_attendance_variance',
      'statusFor',
    ]) {
      assert.ok(targets.includes(text), `growth targets util includes ${text}`)
    }
    has('apps/web/server/utils/church-growth-export.ts', "name: 'Growth targets'")
    has('apps/web/server/utils/church-growth-export.ts', 'targetSheet(report)')
    has(
      'apps/web/server/api/reports/church-growth-targets.get.ts',
      "requireCan(scope, 'growth_targets', 'read')",
    )
    has(
      'apps/web/server/api/reports/church-growth-targets.put.ts',
      "requireCan(scope, 'growth_targets', 'update')",
    )
    has(
      'apps/web/server/api/reports/church-growth-targets.put.ts',
      'clearChurchGrowthCache',
    )
  })

  it('renders branch yearly targets and print/PDF controls on the growth page', () => {
    const page = read('apps/web/pages/reports/church-growth.vue')
    for (const text of [
      'Branch yearly targets',
      'Set branch growth targets',
      '/api/reports/church-growth-targets',
      'attendance_variance',
      'special_program_attendance_variance',
      'targetMetricText',
      'ColumnVisibilityMenu',
      'useColumnVisibility',
      'Export CSV',
      'Print / PDF',
      'openPrintReport',
      '/reports/church-growth-print',
      'Send digest now',
      'sendGrowthDigest',
      '/api/reports/church-growth-digest',
      'canManageTargets',
      'canSendDigest',
    ]) {
      assert.ok(page.includes(text), `growth page includes ${text}`)
    }
    const printPage = read('apps/web/pages/reports/church-growth-print.vue')
    for (const text of [
      'AFC Church Growth Report',
      'Print / Save as PDF',
      'Growth scorecard',
      'Branch yearly targets',
      'Attendance by service',
      'Branch growth leaderboard',
      'Special programmes',
      'autoprint',
    ]) {
      assert.ok(printPage.includes(text), `print page includes ${text}`)
    }
  })

  it('builds and sends the growth digest by Telegram and email (weekly cron + manual)', () => {
    const digest = read('apps/web/server/utils/church-growth-digest.ts')
    for (const text of [
      'resolveGrowthDigestYears',
      'loadGrowthDigestLeaders',
      'sendGrowthDigest',
      'sendTelegramTextToChatIds',
      'sendDigestEmail',
      'isEmailBlockedForSend',
      'NUXT_SMTP_HOST',
      'Church Growth Digest',
      'Open report',
      'Top branches',
      'Declining services',
      'Special programmes',
      'Branch targets',
      "filterValue('area')",
      'branchAllowedForScope',
    ]) {
      assert.ok(digest.includes(text), `growth digest includes ${text}`)
    }
    const cron = read('apps/web/server/api/cron/church-growth-digest.post.ts')
    for (const text of [
      'isLoopback',
      'x-afc-cron-secret',
      'resolveGrowthDigestYears',
      'sendGrowthDigest',
      'directusServerToken',
    ]) {
      assert.ok(cron.includes(text), `cron endpoint includes ${text}`)
    }
    has(
      'apps/web/server/api/reports/church-growth-digest.post.ts',
      "requireCan(scope, 'growth_targets', 'update')",
    )
    has('apps/web/server/api/reports/church-growth-digest.post.ts', 'sendGrowthDigest')
    existsSyncCheck('scripts/ops/afc-church-growth-digest-cron.sh')
    has('scripts/ops/afc-church-growth-digest-cron.sh', '/api/cron/church-growth-digest')
  })
})

function existsSyncCheck(rel) {
  assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)
}
