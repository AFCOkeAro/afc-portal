/**
 * AFC-1476 Dec 2026 batch 139 contract:
 * - Reports group has one Annual reports tab; Annual/Qtr/Mth/Wks/Charts are
 *   submenu views inside the annual report workspace.
 * - Annual report ignores legacy duplicate sessions when a sheet-linked
 *   session for the same branch/date/service exists, and service summary
 *   average/peak follow the branch compilation (sum of branch averages/peaks).
 * - Service-type filter applies to attendance/growth reports and weekly
 *   growth supports client-side sorting.
 *
 * Run: node --test tests/web/dec2026-batch139-annual-single-tab.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('single Annual reports tab with submenu', () => {
  const nav = codeOf('apps/web/utils/navigation.ts')
  const workspace = codeOf('apps/web/components/AnnualReportWorkspace.vue')

  it('keeps only one reports-group navigation entry for annual reports', () => {
    assert.match(nav, /label: 'Annual reports',\s*to: '\/reports\/annual'/)
    assert.doesNotMatch(nav, /to: '\/reports\/quarters'/)
    assert.doesNotMatch(nav, /to: '\/reports\/months'/)
    assert.doesNotMatch(nav, /to: '\/reports\/weeks'/)
    assert.doesNotMatch(nav, /to: '\/reports\/charts'/)
  })

  it('renders the Annual / Qtr / Mth / Wks / Charts submenu inside the workspace', () => {
    assert.match(workspace, /aria-label="Annual report views"/)
    for (const [label, route] of [
      ['Annual', '/reports/annual'],
      ['Qtr', '/reports/quarters'],
      ['Mth', '/reports/months'],
      ['Wks', '/reports/weeks'],
      ['Charts', '/reports/charts'],
    ]) {
      assert.match(workspace, new RegExp(`label: '${label}',\\s*to: '${route}'`))
    }
    assert.match(workspace, /<SectionHubTabs group="reports" active="\/reports\/annual"/)
  })
})

describe('annual report reconciliation and service filtering', () => {
  const src = codeOf('apps/web/server/utils/annual-report.ts')

  it('deduplicates legacy sessions already represented by a sheet session', () => {
    assert.match(src, /sheetServiceKeys/)
    assert.match(
      src,
      /if \(!session\.sheet_id && sheetServiceKeys\.has\(dedupeKey\)\) continue/,
    )
  })

  it('uses branch-summed service average and peak for aggregate reports', () => {
    assert.match(src, /function aggregateServiceMetrics/)
    assert.match(src, /averageSum \+=/)
    assert.match(src, /peakSum \+=/)
    assert.match(src, /average: frequency > 0 \? Math\.round\(averageSum\) : 0/)
    assert.match(src, /peak: peakSum/)
  })

  it('supports service-type filtering and weekly sorting', () => {
    assert.match(src, /selectedService/)
    assert.match(src, /serviceOptions/)
    assert.match(src, /service: selectedService \|\| null/)
    assert.match(
      src,
      /const baselineServiceKey = selectedService \|\| BASELINE_SERVICE_KEY/,
    )
    assert.match(src, /const effectiveRecords = attendanceRecords\.filter/)
    const workspace = codeOf('apps/web/components/AnnualReportWorkspace.vue')
    assert.match(workspace, /label="Service type"/)
    assert.match(workspace, /label="Sort weeks by"/)
    assert.match(workspace, /const sortedWeeks = computed/)
    assert.match(workspace, /Attendance high–low/)
    assert.match(workspace, /v-for="w in sortedWeeks"/)
  })
})
