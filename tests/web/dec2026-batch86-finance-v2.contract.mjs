/**
 * Batch 86 contract — Finance v2 automatic monthly summaries/XLSX, weekly
 * no-entry/late approval/Sunday dates, other inflows + expenses tab, cash/bank
 * controls, intervention branch setting, budget forecasting, attendance future
 * dates, outreach/treasurer role modules and schools secretary list fix.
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
const has = (rel, pattern) => assert.match(codeOf(rel), pattern)
const exists = (rel) => assert.ok(existsSync(path.join(root, rel)), `${rel} exists`)

describe('batch 86 — finance v2 migration and model', () => {
  const migration = 'services/directus/schema/migrations/20261224_0281_finance_v2.sql'
  it('adds v2 tables, weekly metadata, transfer accounts and intervention rate', () => {
    exists(migration)
    exists(
      'services/directus/schema/migrations/rollback/20261224_0281_finance_v2.down.sql',
    )
    const sql = codeOf(migration)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS finance_inflows/)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS finance_expenses/)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS finance_transfers/)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS finance_branch_settings/)
    assert.match(sql, /ADD COLUMN IF NOT EXISTS no_entry boolean/)
    assert.match(
      sql,
      /approval_status IN \('not_required','pending','approved','rejected'\)/,
    )
    assert.match(sql, /pays_intervention/)
    assert.match(sql, /olomowewe/i)
    assert.match(sql, /630012-00/)
    assert.match(sql, /620001-BR/)
    assert.match(sql, /intervention_rate/)
  })
  it('shared schemas cover inflows, no-entry, expenses, transfers, settings and approvals', () => {
    const shared = codeOf('packages/shared/src/schemas/finance-real.ts')
    assert.match(shared, /financeInflowSchema/)
    assert.match(shared, /no_entry: booleanish/)
    assert.match(shared, /financeExpenseFormSchema/)
    assert.match(shared, /financeTransferFormSchema/)
    assert.match(shared, /bank_withdrawal/)
    assert.match(shared, /cash_lodgement/)
    assert.match(shared, /financeBranchSettingSchema/)
    assert.match(shared, /financeWeeklyApprovalSchema/)
    assert.match(codeOf('packages/shared/src/schemas/weca.ts'), /intervention_rate/)
    const portal = codeOf('apps/web/server/utils/portal.ts')
    for (const table of [
      'finance_inflows',
      'finance_expenses',
      'finance_transfers',
      'finance_branch_settings',
    ]) {
      assert.ok(portal.includes(`'${table}'`), `${table} in server-token registers`)
    }
  })
})

describe('batch 86 — weekly remittance controls and expenses', () => {
  const post = codeOf('apps/web/server/api/finance/weekly-remittances/index.post.ts')
  const patch = codeOf('apps/web/server/api/finance/weekly-remittances/[id].patch.ts')
  const get = codeOf('apps/web/server/api/finance/weekly-remittances/index.get.ts')
  const api = codeOf(
    'apps/web/server/api/finance/weekly-remittances/[id]/approval.patch.ts',
  )
  const util = codeOf('apps/web/server/utils/finance-summary.ts')
  const weeklyUi = codeOf('apps/web/components/FinanceRealWeekly.vue')
  const expensesUi = codeOf('apps/web/components/FinanceRealExpenses.vue')
  const expensePost = codeOf('apps/web/server/api/finance/expenses/index.post.ts')
  const transferPost = codeOf('apps/web/server/api/finance/transfers/index.post.ts')

  it('defaults week date to Sunday, blocks future dates and gates delayed weeks by zone approval', () => {
    assert.match(util, /weekSundayForMonth/)
    assert.match(util, /isFutureDate/)
    assert.match(util, /isLateWeekDate/)
    assert.match(util, /canApproveLateWeek/)
    assert.match(util, /dueSundayDatesInMonth/)
    assert.match(util, /sundayDatesInMonth\(month\)\.filter\(\(date\) => date <= today\)/)
    assert.match(post, /weekSundayForMonth/)
    assert.match(post, /future_date/)
    assert.match(post, /late_approval_required/)
    assert.match(post, /approval_status/)
    assert.match(patch, /late_approval_required/)
    assert.match(patch, /late_approval_required/)
    assert.match(patch, /zone approval/)
    assert.match(api, /zone_approval_required/)
    assert.match(api, /approval_status/)
    assert.match(weeklyUi, /sundayForMonth/)
    assert.match(weeklyUi, /Income cannot be posted to a future date/)
    assert.match(weeklyUi, /Approve late/)
    assert.match(
      weeklyUi,
      /const isCurrentMonth = defaultMonth === todayIso\.slice\(0, 7\)/,
    )
  })

  it('supports no-entry weeks, other cash inflow code picker, and submission chart', () => {
    assert.match(
      codeOf('apps/web/server/utils/finance-weekly.ts'),
      /validateInflowAccounts/,
    )
    assert.match(
      codeOf('apps/web/server/utils/finance-weekly.ts'),
      /replaceWeeklyInflows/,
    )
    assert.match(post, /no_entry/)
    assert.match(get, /submission_chart/)
    assert.match(get, /pending_weeks/)
    assert.match(get, /no_entry/)
    assert.match(weeklyUi, /No-entry week/)
    assert.match(weeklyUi, /Other cash inflows/)
    assert.match(weeklyUi, /inflowAccountOptions/)
    assert.match(weeklyUi, /Other cash inflows/)
    assert.doesNotMatch(weeklyUi, /label="Add payment"/)
  })

  it('moves expense capture to expenses tab with chart codes and bank/cash controls', () => {
    exists('apps/web/components/FinanceRealExpenses.vue')
    exists('apps/web/server/api/finance/expenses/index.post.ts')
    assert.match(expensesUi, /Expenses by month and chart code/)
    assert.match(expensesUi, /Choose expense code/)
    assert.match(
      codeOf('apps/web/components/FinanceRealBankTransfers.vue'),
      /Bank withdrawals and cash lodgements/,
    )
    assert.match(
      codeOf('apps/web/components/FinanceHubTabs.vue'),
      /Expenses & Cash Controls/,
    )
    assert.match(expensePost, /insufficient_cash/)
    assert.match(expensePost, /insufficient_bank/)
    assert.match(expensePost, /future_date/)
    assert.match(transferPost, /bank_withdrawal/)
    assert.match(transferPost, /cash_lodgement/)
    assert.match(transferPost, /insufficient_bank/)
    assert.match(transferPost, /insufficient_cash/)
    assert.match(util, /computeAvailableFunds/)
  })
})

describe('batch 86 — automatic monthly financial summary, attendance, templates and export', () => {
  const summary = codeOf('apps/web/server/utils/finance-summary.ts')
  const route = codeOf('apps/web/server/api/finance/monthly-summaries/index.get.ts')
  const exportRoute = codeOf(
    'apps/web/server/api/finance/monthly-summaries/export.xlsx.get.ts',
  )
  const xlsx = codeOf('apps/web/server/utils/finance-xlsx.ts')
  const statementsUi = codeOf('apps/web/components/FinanceRealStatements.vue')
  const hub = codeOf('apps/web/pages/finance/index.vue')

  it('auto-builds branch/zone/area summaries from weekly/inflows/expenses/transfers', () => {
    assert.match(summary, /loadMonthlySummaries/)
    assert.match(summary, /loadRawFinanceRows/)
    assert.match(summary, /tithes_offerings/)
    assert.match(summary, /finance_expenses/)
    assert.match(summary, /finance_inflows/)
    assert.match(summary, /finance_transfers/)
    assert.match(summary, /consolidateBranchSummaries/)
    assert.match(summary, /buildAreaMonthSummary/)
    assert.match(route, /loadMonthlySummaries/)
    assert.match(statementsUi, /monthly-summaries/)
    assert.match(statementsUi, /Monthly Statement/)
    assert.doesNotMatch(statementsUi, /New statement/)
    assert.doesNotMatch(statementsUi, /Apply 2026 formula/)
  })

  it('pulls devotional attendance monthly and flags incomplete attendance/remittance', () => {
    assert.match(summary, /session_type: \{ _eq: 'devotional' \}/)
    assert.match(summary, /attendance_incomplete/)
    assert.match(summary, /remittance_incomplete/)
    assert.match(summary, /late_approval_pending/)
    assert.match(statementsUi, /Attendance incomplete/)
    assert.match(statementsUi, /Remittance incomplete/)
  })

  it('supports intervention branch setting and auto-sums weekly Tithes into month', () => {
    assert.match(summary, /paysIntervention/)
    assert.match(summary, /interventionDue/)
    assert.match(summary, /intervention_rate/)
    assert.match(
      codeOf('apps/web/server/api/finance/branch-settings/index.patch.ts'),
      /pays_intervention/,
    )
    const branchSettingsUi = codeOf('apps/web/components/FinanceRealBranchSettings.vue')
    assert.match(branchSettingsUi, /saveIntervention/)
    assert.match(branchSettingsUi, /Pays intervention funds monthly/)
    assert.match(branchSettingsUi, /saveOpeningCash/)
    assert.match(statementsUi, /can_manage_intervention/)
  })

  it('exports template-matched XLSX with branch/zone/area and multi-month sheets', () => {
    assert.match(xlsx, /BRANCH MONTHLY FINANCIAL STATEMENT/)
    assert.match(xlsx, /AREA MONTHLY FINANCIAL STATEMENT/)
    assert.match(xlsx, /CODE\/SAGE/)
    assert.match(xlsx, /TOTAL CASH INFLOW/)
    assert.match(xlsx, /TOTAL CASH REMITTANCE/)
    assert.match(xlsx, /BALANCE CARRIED FORWARD/)
    assert.match(xlsx, /CONSOLIDATED/)
    assert.match(xlsx, /AREA/)
    assert.match(xlsx, /monthList/)
    assert.match(exportRoute, /buildFinanceWorkbook/)
    assert.match(
      codeOf('apps/web/server/utils/xlsx.ts'),
      /matrix\?: XlsxCellValue\[\]\[\]/,
    )
  })

  it('renames monthly statement to Monthly financial summary in hub/nav', () => {
    assert.match(
      codeOf('apps/web/components/FinanceHubTabs.vue'),
      /Monthly Financial Summary/,
    )
    assert.match(hub, /FinanceHubTabs/)
    assert.match(codeOf('apps/web/utils/navigation.ts'), /Monthly financial summary/)
    assert.match(codeOf('apps/web/utils/navigation.ts'), /Expenses & cash controls/)
  })
})

describe('batch 86 — budgets, attendance future dates, schools and roles', () => {
  const budgetGet = codeOf('apps/web/server/api/finance/budgets/index.get.ts')
  const budgetUi = codeOf('apps/web/components/FinanceRealBudgets.vue')
  const attendancePut = codeOf('apps/web/server/api/attendance/sheets/index.put.ts')
  const attendancePage = codeOf('apps/web/pages/attendance/weekly/index.vue')
  const locations = codeOf('apps/web/server/api/outreach-locations/index.get.ts')
  const avs = codeOf('apps/web/pages/avs.vue')
  const positions = codeOf('apps/web/server/utils/position-modules.ts')
  const modulesGet = codeOf('apps/web/server/api/admin/role-modules.get.ts')
  const modulesPage = codeOf('apps/web/pages/admin/role-modules.vue')
  const profiles = codeOf('packages/shared/src/role-profiles.ts')

  it('budget actuals read automatic finance records and UI adds forecast/past-year review', () => {
    assert.match(budgetGet, /finance_weekly_remittances/)
    assert.match(budgetGet, /finance_inflows/)
    assert.match(budgetGet, /finance_expenses/)
    assert.doesNotMatch(budgetGet, /finance_monthly_statements/)
    assert.match(budgetUi, /Forecast &amp; year-end projection/)
    assert.match(budgetUi, /Past years:/)
    assert.match(budgetUi, /All branches/)
    assert.match(
      codeOf('apps/web/server/api/finance/budgets/index.post.ts'),
      /account\.scope_level === form\.scope_type/,
    )
  })

  it('blocks future attendance dates on weekly sheets and session edits', () => {
    assert.match(attendancePut, /future_date/)
    assert.match(attendancePut, /new Date\(\)\.toISOString\(\)\.slice\(0, 10\)/)
    assert.match(codeOf('apps/web/server/api/attendance/index.post.ts'), /future_date/)
    assert.match(
      codeOf('apps/web/server/api/attendance/sessions/[id].patch.ts'),
      /future_date/,
    )
    assert.match(attendancePage, /Attendance cannot be recorded for a future date/)
    assert.match(attendancePage, /:max="todayIsoDate"/)
  })

  it('schools list returns linked secretaries and AVS page loads them with locations', () => {
    assert.match(locations, /outreach_location_secretaries/)
    assert.match(locations, /secretaries: secretariesByLocation/)
    assert.match(avs, /loadedAssignments/)
    assert.match(avs, /location\.secretaries/)
  })

  it('role modules add Outreach & AVS and Treasurer role ticks', () => {
    assert.match(positions, /OUTREACH_POSITION_MODULES/)
    assert.match(positions, /area_coordinator/)
    assert.match(positions, /zone_strategy_planning/)
    assert.match(positions, /zone_secretariat_services/)
    assert.match(positions, /branch_leader/)
    assert.match(positions, /TREASURER_POSITION_MODULES/)
    assert.match(positions, /branch_treasurer/)
    assert.match(positions, /zone_treasurer/)
    assert.match(positions, /area_treasurer/)
    assert.match(positions, /leadership_appointments/)
    assert.match(modulesGet, /Outreach & AVS roles/)
    assert.match(modulesGet, /Treasurer roles/)
    assert.match(modulesPage, /outreach/)
    assert.match(modulesPage, /treasurer/)
    assert.match(profiles, /branch_treasurer/)
    assert.match(profiles, /zone_treasurer/)
    assert.match(profiles, /area_treasurer/)
  })
})
