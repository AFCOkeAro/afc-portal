/**
 * AFC-1476 Dec 2026 batch 138 contract:
 * - Annual ministry report pages for Year, Quarters, Months, Weeks and Charts.
 * - Scoped API payload covers attendance by service, newcomers, blessings,
 *   programmes, projects, celebrations, weddings, funerals, MTD/QTD/YTD,
 *   quarterly, monthly and weekly growth with prior-year comparison.
 * - DOCX export for a branch, zone or area uses real Word tables.
 *
 * Run: node --test tests/web/dec2026-batch138-annual-reports.contract.mjs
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

describe('annual report API and report engine', () => {
  it('ships scoped annual report and DOCX endpoints', () => {
    assert.ok(exists('apps/web/server/api/reports/annual.get.ts'))
    assert.ok(exists('apps/web/server/api/reports/annual-export.get.ts'))
    const get = codeOf('apps/web/server/api/reports/annual.get.ts')
    assert.match(get, /getPortalScope/)
    assert.match(get, /requireCan\(scope, 'attendance_sessions', 'read'\)/)
    assert.match(get, /buildAnnualReport/)
    const exp = codeOf('apps/web/server/api/reports/annual-export.get.ts')
    assert.match(exp, /buildAnnualReport/)
    assert.match(exp, /buildDocx/)
    assert.match(exp, /wordprocessingml\.document/)
  })

  it('builds all requested annual sections and comparisons', () => {
    const src = codeOf('apps/web/server/utils/annual-report.ts')
    for (const needle of [
      'scopeType',
      'priorYear',
      'services',
      'quarters',
      'months',
      'weeks',
      'newcomers',
      'blessings',
      'programmes',
      'programmeDetails',
      'church_quarterly_reports',
      'infrastructureStatus',
      'ongoingProjects',
      'recentProjects',
      'celebrations',
      'newBirths',
      'weddings',
      'funerals',
      'marriage_cases',
      'funeral_cases',
      'mtd',
      'qtd',
      'ytd',
    ]) {
      assert.match(src, new RegExp(needle), `report engine includes ${needle}`)
    }
    assert.match(src, /attendance_sheets/)
    assert.match(src, /attendance_sessions/)
    assert.match(src, /attendance_counts/)
    assert.match(src, /growthPct/)
  })

  it('adds real Word tables to the DOCX writer', () => {
    const src = codeOf('apps/web/server/utils/simple-documents.ts')
    assert.match(src, /ReportDocumentTable/)
    assert.match(src, /<w:tbl>/)
    assert.match(src, /<w:tblBorders>/)
    assert.match(src, /tables\?: ReportDocumentTable\[\]/)
  })
})

describe('annual report pages, charts and DOCX controls', () => {
  it('ships Year, Quarters, Months, Weeks and Charts pages', () => {
    for (const route of ['annual', 'quarters', 'months', 'weeks', 'charts']) {
      assert.ok(exists(`apps/web/pages/reports/${route}.vue`), route)
    }
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /\/reports\/annual/)
    const subnav = codeOf('apps/web/components/AnnualReportWorkspace.vue')
    for (const route of [
      '/reports/annual',
      '/reports/quarters',
      '/reports/months',
      '/reports/weeks',
      '/reports/charts',
    ]) {
      assert.match(subnav, new RegExp(route), route)
    }
    const hub = codeOf('apps/web/pages/reports/index.vue')
    assert.match(hub, /Annual reports & growth/)
  })

  it('shows summary, growth, charts and scoped DOCX download', () => {
    const src = codeOf('apps/web/components/AnnualReportWorkspace.vue')
    assert.match(src, /\/api\/reports\/annual-export/)
    assert.match(src, /Download DOCX/)
    assert.match(src, /PageFilterBar/)
    assert.match(src, /Attendance by service/)
    assert.match(src, /Newcomers & blessings by quarter/)
    assert.match(src, /Special programmes/)
    assert.match(src, /Branch projects, infrastructure/)
    assert.match(src, /Celebrations & pastoral milestones/)
    assert.match(src, /Funerals/)
    assert.match(src, /TrendChart/)
    assert.match(src, /BarChart/)
    assert.match(src, /MTD|Month to date/)
  })
})
