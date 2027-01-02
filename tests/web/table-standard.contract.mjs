/**
 * Table standard contract (batch 170).
 *
 * Every new portal table must ship the four controls from AGENTS.md:
 * sortable headers, a filter/search control, column visibility using
 * useColumnVisibility/ColumnVisibilityMenu, and filtered CSV export.
 *
 * Existing pre-standard tables are frozen in LEGACY_TABLE_GAPS below.
 * Removing a file from that list (after adding its controls) is encouraged;
 * adding a new table to it is not.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const webRoot = path.join(root, 'apps/web')

const LEGACY_TABLE_GAPS = new Set([
  'components/AnnualReportWorkspace.vue',
  'components/AttendanceAccessLinksPanel.vue',
  'components/AttendanceBlessingsReport.vue',
  'components/AttendanceSpecialTrackingDashboard.vue',
  'components/AttendanceTrackingDashboard.vue',
  'components/CoordinateCompletionTool.vue',
  'components/DocumentsLibrary.vue',
  'components/EventAccommodationPanel.vue',
  'components/EventInvitationsPanel.vue',
  'components/FinanceAccountCodesPanel.vue',
  'components/FinanceRealAllowances.vue',
  'components/FinanceRealBankAccounts.vue',
  'components/FinanceRealBankReconciliation.vue',
  'components/FinanceRealBankTransfers.vue',
  'components/FinanceRealBudgets.vue',
  'components/FinanceRealCashCertificate.vue',
  'components/FinanceRealChart.vue',
  'components/FinanceRealExpenses.vue',
  'components/FinanceRealRequisitions.vue',
  'components/FinanceRealStatements.vue',
  'components/FinanceRealSubmissionChart.vue',
  'components/FinanceRealWeekly.vue',
  'components/FinanceRealWeeklyBudget.vue',
  'components/FinanceSummaryView.vue',
  'components/HierarchyProfileView.vue',
  'components/OutreachWeeklyReports.vue',
  'components/QueryChart.vue',
  'components/ScheduleBuilder.vue',
  'components/TaskViews.vue',
  'components/TeachingRosterBoard.vue',
  'components/VisitorFunnelPanel.vue',
  'components/VisitorsListView.vue',
  'components/WelfareReportsPanel.vue',
  'pages/admin/roles.vue',
  'pages/attendance/[id].vue',
  'pages/attendance/weekly/index.vue',
  'pages/attendance/weekly/print.vue',
  'pages/automations.vue',
  'pages/avs.vue',
  'pages/campaigns/[id].vue',
  'pages/campus/students/[id].vue',
  'pages/churches/index.vue',
  'pages/communications/[id].vue',
  'pages/conference-centres/[id].vue',
  'pages/events/[id]/print-queue.vue',
  'pages/events/[id].vue',
  'pages/finance/event-finance.vue',
  'pages/hardening/status.vue',
  'pages/households/[id].vue',
  'pages/imports.vue',
  'pages/organiser/events/[id].vue',
  'pages/outreach/dashboard.vue',
  'pages/people/dashboard.vue',
  'pages/reports/church-growth-print.vue',
  'pages/reports/multi-year.vue',
  'pages/services/[id].vue',
  'pages/services/templates.vue',
  'pages/sunday-school/[id].vue',
  'pages/tasks/[id].vue',
  'pages/telegram/app.vue',
  'pages/welfare/[id].vue',
  'pages/workers/index.vue',
  'pages/youth/book-club.vue',
  'pages/youth/campus-forum.vue',
  'pages/youth/digital-skills.vue',
  'pages/youth/mindshift.vue',
  'pages/youth/monthly-reports.vue',
  'pages/youth/special-programs.vue',
  'pages/youth/trackers/coaching.vue',
  'pages/youth/trackers/school-leavers.vue',
])

const REQUIRED_CONTROLS = [
  ['columns', /ColumnVisibilityMenu|useColumnVisibility/],
  ['filter', /PageFilterBar|filter|search/i],
  ['sort', /<th\b|SortableTh/],
  ['csv', /Export CSV|\.csv|downloadCsv|CSV/i],
]

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

function tableIssues(text) {
  return REQUIRED_CONTROLS.filter(([, pattern]) => !pattern.test(text)).map(
    ([name]) => name,
  )
}

describe('table standard for new tables', () => {
  it('every non-legacy table has columns, filter, sortable headers and CSV export', () => {
    const files = walk(webRoot).filter(
      (file) => file.endsWith('.vue') && !file.includes('/.nuxt/'),
    )
    const missing = []
    for (const file of files) {
      const rel = path.relative(webRoot, file).replaceAll('\\', '/')
      const text = readFileSync(file, 'utf8')
      if (!/<table\b/.test(text)) continue
      if (LEGACY_TABLE_GAPS.has(rel)) continue
      const issues = tableIssues(text)
      if (issues.length > 0) missing.push(`${rel}: ${issues.join(',')}`)
    }
    assert.deepEqual(
      missing,
      [],
      `new tables missing standard controls:\n${missing.join('\n')}`,
    )
  })
})
