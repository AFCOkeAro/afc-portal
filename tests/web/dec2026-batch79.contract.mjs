/**
 * Batch 79 contract — production departments fix, campus-forum register
 * parity, attendance special-program filters, Missionary Funds label and
 * finance year selectors.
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
    .replace(/\/\/.*/g, '')

describe('batch 79 — departments production 500 regression', () => {
  it('spreads Map values into an iterable before mapping', () => {
    const src = codeOf('apps/web/server/api/departments/index.get.ts')
    assert.match(src, /\[\.\.\.branchMeta\.values\(\)\]\.map/)
    assert.doesNotMatch(src, /\.\.\.branchMeta\.values\(\)\.map/)
  })
})

describe('batch 79 — campus forum student register parity', () => {
  const api = codeOf('apps/web/server/api/youth/campus-forum.get.ts')
  const page = codeOf('apps/web/pages/youth/campus-forum.vue')

  it('reads the same campus_students + undergraduate people union as the tracker', () => {
    assert.match(api, /campusTrackerRows/)
    assert.match(api, /educationPeopleRows/)
    assert.match(api, /campusPersonIds/)
    assert.match(api, /undergradLevelFromProfile/)
    assert.match(api, /row\.study_level !== 'graduated'/)
    assert.match(
      api,
      /} catch \{\n\s+const profileRows = \(profilesRes\.data \?\? \[\]\)/,
    )
  })

  it('renders campus, admission year and year-on-campus columns', () => {
    assert.match(page, /Campus<\/th>/)
    assert.match(page, /Admission year/)
    assert.match(page, /Year on campus/)
    assert.match(page, /s\.campus \|\| '—'/)
    assert.match(page, /No campus students in your scope yet/)
  })
})

describe('batch 79 — attendance special-program filter', () => {
  it('accepts special_program in the shared report query schema', () => {
    const shared = codeOf('packages/shared/src/schemas/attendance-split.ts')
    assert.match(shared, /ATTENDANCE_SPECIAL_PROGRAMS/)
    assert.match(
      shared,
      /special_program: z\.enum\(ATTENDANCE_SPECIAL_PROGRAMS\)\.optional\(\)/,
    )
  })

  it('filters session lists by special attendance sheets', () => {
    const api = codeOf('apps/web/server/api/attendance/index.get.ts')
    assert.match(api, /specialProgram/)
    assert.match(api, /special_program: \{ _eq: specialProgram \}/)
    assert.match(api, /sheet_id: \{ _in: ids \}/)
    const page = codeOf('apps/web/pages/attendance/index.vue')
    assert.match(page, /ATTENDANCE_SPECIAL_PROGRAMS/)
    assert.match(page, /special_program: specialProgram\.value/)
    assert.match(page, /Filter by program type/)
  })

  it('filters split reports + CSV export by special program, including children', () => {
    const util = codeOf('apps/web/server/utils/attendance-report.ts')
    assert.match(util, /specialProgram\?: string/)
    assert.match(util, /special_program: \{ _eq: options\.specialProgram \}/)
    assert.match(util, /specialProgram: query\.special_program/)
    assert.match(util, /special_program: query\.special_program \?\? null/)
    const csv = codeOf('apps/web/server/api/attendance/report.csv.get.ts')
    assert.match(csv, /specialProgram: report\.filters\.special_program/)
    const view = codeOf('apps/web/components/ProgrammeReportView.vue')
    assert.match(view, /ATTENDANCE_SPECIAL_PROGRAM_LABELS/)
    assert.match(view, /special_program/)
    assert.match(
      read('packages/shared/src/schemas/attendance-weekly.ts'),
      /christmas_program/,
    )
  })
})

describe('batch 79 — finance labels and year selectors', () => {
  it('labels Missionary Funds everywhere finance renders the MF line', () => {
    for (const rel of [
      'apps/web/components/FinanceSummaryView.vue',
      'apps/web/pages/finance/returns/[id].vue',
      'apps/web/pages/finance/formulas.vue',
    ]) {
      const src = read(rel)
      assert.match(src, /Missionary Funds/)
      assert.doesNotMatch(src, /Ministerial Fund/)
    }
  })

  it('adds year selectors to summary, dashboard and record filters + API year filter', () => {
    const summary = codeOf('apps/web/components/FinanceSummaryView.vue')
    assert.match(summary, /Summary year/)
    assert.match(summary, /selectedYear/)
    const dashboard = codeOf('apps/web/components/FinanceDashboardView.vue')
    assert.match(dashboard, /WECA summary year/)
    assert.match(dashboard, /selectedYear/)
    const records = codeOf('apps/web/components/FinanceRecordsView.vue')
    assert.match(records, /Filter by year/)
    assert.match(records, /yearOptions/)
    const api = codeOf('apps/web/server/api/finance/records/index.get.ts')
    assert.match(api, /query\.year/)
    assert.match(api, /_gte: `\$\{year\}-01-01`/)
  })
})
