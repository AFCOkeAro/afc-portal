/**
 * Batch 163 contract — click-friction quick wins.
 *
 * Run: node --test tests/web/20270101-batch163-click-friction.contract.mjs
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

describe('batch 163 — dashboard and navigation shortcuts', () => {
  it('main dashboard exposes permission-gated quick actions', () => {
    const page = codeOf('apps/web/pages/dashboard.vue')
    for (const label of [
      'Record attendance',
      'New visitor',
      'New person',
      'New household',
      'New task',
      'Add expense',
      'New communication',
    ]) {
      assert.ok(page.includes(label), `quick action: ${label}`)
    }
    assert.match(page, /canRecordAttendance/)
    assert.match(page, /to="\/finance\?tab=expenses&new=1"/)
  })

  it('command palette offers extra gated create actions', () => {
    const palette = codeOf('apps/web/components/CommandPalette.vue')
    for (const target of [
      '/visitors?new=1',
      '/tasks?new=1',
      '/announcements?new=1',
      '/welfare?new=1',
      '/blessings?new=1',
    ]) {
      assert.ok(palette.includes(target), `palette create: ${target}`)
    }
  })

  it('report scorecards carry the selected scope into drill-downs', () => {
    const reports = codeOf('apps/web/pages/reports/index.vue')
    assert.match(reports, /function withScope\(path: string\)/)
    assert.match(reports, /:to="withScope\('\/attendance'\)"/)
    assert.match(reports, /:to="withScope\('\/attendance\/weekly'\)"/)
    assert.match(reports, /:to="withScope\('\/blessings'\)"/)
    assert.match(reports, /:to="withScope\('\/events'\)"/)
  })
})

describe('batch 163 — faster repeated data entry', () => {
  it('visitor intake keeps context and branch for the next visitor', () => {
    const modal = codeOf('apps/web/components/VisitorFormModal.vue')
    assert.match(modal, /Save & add another/)
    assert.match(modal, /LAST_BRANCH_KEY = 'afc:visitor:last-branch'/)
    assert.match(modal, /rememberedBranch\(\)/)
    assert.match(modal, /function clearForNextVisitor/)
    assert.match(modal, /async function submit\(keepOpen = false\)/)
    assert.match(modal, /if \(!props\.visitor && keepOpen\)/)
    assert.match(modal, /visitor_first_name: ''/)
  })

  it('household wizard prefills added members from the head', () => {
    const page = codeOf('apps/web/pages/households/new.vue')
    assert.match(page, /const head = members\.value\.find/)
    assert.match(page, /next\.last_name = head\.last_name/)
    assert.match(page, /next\.branch = head\.branch \?\? branch\.value \?\? undefined/)
    assert.match(page, /next\.membership_status = head\.membership_status/)
    assert.match(page, /next\.consent_sms = head\.consent_sms/)
  })

  it('finance expenses and transfers add another with retained defaults', () => {
    const expenses = codeOf('apps/web/components/FinanceRealExpenses.vue')
    assert.match(expenses, /Save & add another/)
    assert.match(expenses, /lastExpenseDefaults/)
    assert.match(expenses, /async function saveExpense\(keepOpen = false\)/)
    assert.match(expenses, /route\.query\.new === undefined/)
    const transfers = codeOf('apps/web/components/FinanceRealBankTransfers.vue')
    assert.match(transfers, /Save & add another/)
    assert.match(transfers, /lastTransferDefaults/)
    assert.match(transfers, /async function saveTransfer\(keepOpen = false\)/)
  })

  it('weekly remittances can duplicate into next week', () => {
    const weekly = codeOf('apps/web/components/FinanceRealWeekly.vue')
    assert.match(weekly, /function duplicateNextWeek\(row: WeeklyRow\)/)
    assert.match(weekly, /label="Duplicate next week"/)
    assert.match(weekly, /addDaysIso\(baseDate, 7\)/)
  })

  it('attendance keeps a sticky save bar and remembers the last branch', () => {
    const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /LAST_BRANCH_KEY = 'afc-attendance-last-branch:v1'/)
    assert.match(weekly, /function rememberBranch/)
    assert.match(weekly, /function readRememberedBranch/)
    assert.match(weekly, /sticky top-16 z-20/)
    assert.ok(weekly.includes('Save attendance'))
  })

  it('quarterly and monthly reports copy the previous period and keep draft available', () => {
    const quarterly = codeOf('apps/web/pages/churches/quarterly-reports.vue')
    assert.match(quarterly, /function previousQuarterKey/)
    assert.match(quarterly, /function copyPreviousQuarter/)
    assert.match(quarterly, /Copy from/)
    const youth = codeOf('apps/web/pages/youth/monthly-reports.vue')
    assert.match(youth, /function previousMonthKey/)
    assert.match(youth, /function copyPreviousMonth/)
    assert.match(youth, /function goStep\(target: number\)/)
    assert.match(youth, /@click="goStep\(s\.id\)"/)
    assert.match(youth, /label="Save draft"/)
    assert.match(youth, /v-if="step === steps\.length"/)
  })
})
