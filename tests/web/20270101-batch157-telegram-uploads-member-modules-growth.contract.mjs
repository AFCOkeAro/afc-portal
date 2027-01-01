import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const has = (rel, text) => assert.ok(read(rel).includes(text), `${rel} includes ${text}`)

describe('batch 157 — Telegram quarterly uploads, member role modules and parity audit', () => {
  it('supports full quarterly fields and photo uploads in Telegram', () => {
    const endpoint = read('apps/web/server/api/telegram/mini/quarterly-report.post.ts')
    const uploads = read('apps/web/server/utils/telegram-mini-reports.ts')
    for (const text of [
      'uploadPhotoFiles',
      "entityType: 'church_quarterly_report'",
      'photos_uploaded',
      'MAX_TELEGRAM_QUARTERLY_PHOTOS',
      'readTelegramReportRequest',
      'validateTelegramReportPhotos',
      'welfare_followup',
      'member_care',
      'infrastructure_status',
      'ongoing_projects',
      'recent_projects',
      'other_notes',
    ]) {
      assert.ok(endpoint.includes(text), `quarterly endpoint includes ${text}`)
    }
    for (const text of [
      'multipart/form-data',
      'readMultipartFormData',
      "part.name === 'payload'",
      "part.name === 'photos'",
      'MAX_TELEGRAM_QUARTERLY_PHOTOS = 6',
      'validateTelegramReportPhotos',
    ]) {
      assert.ok(uploads.includes(text), `mini report upload includes ${text}`)
    }
    const page = read('apps/web/pages/telegram/app.vue')
    for (const text of [
      'quarterlyPhotos',
      'onQuarterlyPhotoPick',
      'chooseQuarterlyPhotos',
      'Add photos',
      'new FormData()',
      "form.append('payload'",
      "form.append('photos'",
      'Welfare — follow-up',
      'Member care / welfare support',
      'Infrastructure status',
      'Ongoing projects',
      'Recent projects completed',
      'Other notes',
    ]) {
      assert.ok(page.includes(text), `Telegram page includes ${text}`)
    }
  })

  it('lists positional role modules on member web login', () => {
    const utility = read('apps/web/server/utils/positional-module-links.ts')
    for (const text of [
      'positionalModuleLinks',
      'positionalRoleLabels',
      'YOUTH_ROUTES',
      'OUTREACH_ROUTES',
      'TREASURER_ROUTES',
      'USHER_ROUTES',
      'MINISTRY_ROUTES',
      'MANAGEMENT_ROUTES',
      'youth_dashboard',
      'finance_weekly',
      'weekly_attendance',
      'outreach_quarterly',
      'sunday_school',
    ]) {
      assert.ok(utility.includes(text), `member module links include ${text}`)
    }
    has('apps/web/server/api/member/modules.get.ts', 'resolvePositionalAccess')
    has('apps/web/server/api/member/modules.get.ts', 'positionalModuleLinks')
    const page = read('apps/web/pages/member/index.vue')
    for (const text of [
      '/api/member/modules',
      'memberPortalLinks',
      'memberRoles',
      'Your role modules',
    ]) {
      assert.ok(page.includes(text), `member page includes ${text}`)
    }
  })

  it('documents Telegram/web/member parity and differences', () => {
    existsSyncCheck('docs/telegram-web-parity-audit.md')
    const doc = read('docs/telegram-web-parity-audit.md')
    for (const text of [
      'How Telegram receives modules',
      'Group-by-group comparison',
      'Known intentional differences',
      'Member login (web)',
      'Quarterly Report',
      'Minutes, Marriage, Funerals, Transfers and Tasks',
      'Your role modules',
    ]) {
      assert.ok(doc.includes(text), `parity audit includes ${text}`)
    }
  })
})

function existsSyncCheck(rel) {
  assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)
}

describe('batch 157 — church growth analytics page and downloads', () => {
  it('builds multi-year growth analytics from the annual report pipeline', () => {
    const util = read('apps/web/server/utils/church-growth.ts')
    for (const text of [
      'buildChurchGrowthReport',
      'buildAnnualReport',
      'buildYearRows',
      'buildScorecard',
      'buildServices',
      'buildProgrammes',
      'buildBranches',
      'buildQuarterRows',
      'buildMonthRows',
      'buildBlessings',
      'buildNewcomers',
      'buildBibleStudy',
      'buildInsights',
      'cagrPct',
      'sharePctLastYear',
      'costPerAttendee',
    ]) {
      assert.ok(util.includes(text), `growth utility includes ${text}`)
    }
    has('apps/web/server/api/reports/church-growth.get.ts', 'buildChurchGrowthReport')
    has('apps/web/server/api/reports/church-growth-export.get.ts', 'buildGrowthWorkbook')
    has('apps/web/server/api/reports/church-growth-export.get.ts', 'growthCsv')
    const exporter = read('apps/web/server/utils/church-growth-export.ts')
    for (const text of [
      'Overview',
      'Growth scorecard',
      'Attendance by service',
      'Quarterly trend',
      'Monthly seasonality',
      'Branch growth',
      'Special programmes',
      'Programme details',
      'Blessings',
      'Newcomers',
      'Bible Study centres',
      'Insights',
      'buildGrowthWorkbook',
      'growthCsv',
    ]) {
      assert.ok(exporter.includes(text), `growth exporter includes ${text}`)
    }
  })

  it('surfaces Church growth page in navigation with Excel/CSV downloads', () => {
    has('apps/web/utils/navigation.ts', "label: 'Church growth 2023–2026'")
    has('apps/web/utils/navigation.ts', "to: '/reports/church-growth'")
    const page = read('apps/web/pages/reports/church-growth.vue')
    for (const text of [
      'Church growth analytics',
      '/api/reports/church-growth',
      '/api/reports/church-growth-export',
      'Download Excel',
      'Download CSV',
      'Growth scorecard',
      'Attendance by service',
      'Quarterly breakdown',
      'Monthly attendance seasonality',
      'Branch growth leaderboard',
      'Special programmes',
      'Blessings breakdown',
      'Newcomers by quarter',
      'Bible Study centres',
      'Recent special programme details',
    ]) {
      assert.ok(page.includes(text), `growth page includes ${text}`)
    }
  })
})
