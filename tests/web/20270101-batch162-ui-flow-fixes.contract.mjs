/**
 * Batch 162 contract — UI/UX broken-flow and safety fixes.
 *
 * Run: node --test tests/web/20270101-batch162-ui-flow-fixes.contract.mjs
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

describe('batch 162 — public and broken routes', () => {
  it('opens public requisition, AVS report, calendar feed and offline fallback routes', () => {
    const guard = codeOf('apps/web/middleware/auth.global.ts')
    for (const route of [
      "'/requisition'",
      "'/avs-weekly-report'",
      "'/calendar/public'",
      "'/offline'",
    ]) {
      assert.ok(guard.includes(route), `PUBLIC_ROUTES includes ${route}`)
    }
  })

  it('keeps the campus student parent rendering its child detail route', () => {
    const page = read('apps/web/pages/campus/students.vue')
    assert.match(page, /<NuxtPage v-else \/>/)
    assert.match(page, /isBareList/)
    assert.match(page, /route\.path\.replace/)
  })

  it('allows canonical section hub routes when their section is visible', () => {
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /const canonical = NAVIGATION_GROUPS\.find/)
    assert.match(nav, /if \(canonical\) return navigationGroupAllowed/)
  })
})

describe('batch 162 — attendance scope and tabs', () => {
  it('initialises session_type, special_program and include_event from the query', () => {
    const page = codeOf('apps/web/pages/attendance/index.vue')
    assert.match(page, /ref\(queryParam\('session_type'\) \?\? 'all'\)/)
    assert.match(page, /ref\(queryParam\('special_program'\) \?\? 'all'\)/)
    assert.match(page, /ref\(queryParam\('include_event'\) === '1'\)/)
    assert.match(page, /include_event: '1'/)
    assert.match(page, /selectReportTab/)
    assert.match(
      page,
      /<VisitorsListView v-else-if="reportTab === 'newcomers'" embedded \/>/,
    )
  })

  it('embedded visitor tabs keep their tab local', () => {
    const visitors = codeOf('apps/web/components/VisitorsListView.vue')
    assert.match(visitors, /defineProps<\{ embedded\?: boolean \}>\(\)/)
    assert.match(visitors, /if \(props\.embedded\) return embeddedTab\.value/)
  })

  it('dashboard attendance cards open the services tab and Churches keeps query scope', () => {
    const dashboard = codeOf('apps/web/pages/dashboard.vue')
    assert.match(dashboard, /tab: 'services'/)
    const churches = codeOf('apps/web/pages/churches/index.vue')
    assert.match(churches, /typeof route\.query\.zone === 'string'/)
    assert.match(churches, /kind\.value !== 'all' \? \{ kind: kind\.value \} : \{\}/)
    assert.match(
      churches,
      /pageScope\.value\.branch \? \{ branch: pageScope\.value\.branch \}/,
    )
  })
})

describe('batch 162 — new-form and finance links', () => {
  it('command palette indexes all permitted routes and create links open forms', () => {
    const palette = codeOf('apps/web/components/CommandPalette.vue')
    assert.match(palette, /NAVIGATION\.filter/)
    assert.match(palette, /to: '\/people\?new=1'/)
    assert.match(palette, /to: '\/events\?new=1'/)
    assert.match(palette, /to: '\/services\?new=1'/)
  })

  it('events, services, minutes and custom forms honour new/fill query actions', () => {
    for (const rel of [
      'apps/web/pages/events/index.vue',
      'apps/web/pages/services/index.vue',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /route\.query\.new !== undefined/, `${rel} handles new`)
      assert.match(src, /showForm\.value = true/, `${rel} opens form`)
    }
    assert.match(
      codeOf('apps/web/pages/minutes/index.vue'),
      /navigateTo\('\/minutes\/new'/,
    )
    const custom = codeOf('apps/web/pages/custom-forms.vue')
    assert.match(custom, /route\.query\.new !== undefined/)
    assert.match(custom, /route\.query\.fill/)
    assert.match(custom, /initial-form-id/)
    assert.match(codeOf('apps/web/components/CustomFormRenderer.vue'), /initialFormId/)
  })

  it('finance tabs sync to the URL and include Event Finance', () => {
    const finance = codeOf('apps/web/pages/finance/index.vue')
    assert.match(
      finance,
      /router\.replace\(\{ query: \{ \.\.\.route\.query, tab: normalized \} \}\)/,
    )
    assert.match(finance, /next === 'event-finance'/)
    const tabs = codeOf('apps/web/components/FinanceHubTabs.vue')
    assert.match(tabs, /key: 'event-finance'/)
  })

  it('office management recent rows link to detail pages', () => {
    const page = codeOf('apps/web/pages/office/management.vue')
    assert.match(page, /function recordLink/)
    assert.match(page, /return `\/tasks\/\$\{id\}`/)
    assert.match(page, /:to="recordLink\(row\)"/)
  })
})

describe('batch 162 — permission-gated cards', () => {
  it('dashboard cards stop linking to forbidden routes', () => {
    const admin = codeOf('apps/web/pages/admin/dashboard.vue')
    assert.match(admin, /canWorkerClaims/)
    assert.match(admin, /canUsers/)
    assert.match(admin, /canImport/)
    const office = codeOf('apps/web/pages/office/dashboard.vue')
    assert.match(office, /canMinutes/)
    assert.match(office, /canTransfers/)
    const reports = codeOf('apps/web/pages/reports/index.vue')
    assert.match(reports, /permissions\.can\(COLLECTIONS\.attendanceSessions, 'read'\)/)
    const peopleTabs = codeOf('apps/web/components/PeopleHubTabs.vue')
    assert.match(peopleTabs, /canSeeHouseholds/)
    const peopleDash = codeOf('apps/web/pages/people/dashboard.vue')
    assert.match(
      peopleDash,
      /<PermissionGate :collection="COLLECTIONS\.households" action="read">/,
    )
  })
})

describe('batch 162 — confirmations and mutation guards', () => {
  it('mounts a shared dismissible-false ConfirmDialog globally', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/components/ConfirmDialog.vue')))
    assert.ok(existsSync(path.join(root, 'apps/web/composables/useConfirmDialog.ts')))
    const dialog = read('apps/web/components/ConfirmDialog.vue')
    assert.match(dialog, /:dismissible="false"/)
    assert.match(read('apps/web/app.vue'), /<ConfirmDialog \/>/)
  })

  it('destructive actions ask before deleting', () => {
    for (const rel of [
      'apps/web/pages/tasks/[id].vue',
      'apps/web/components/FinanceRealAllowances.vue',
      'apps/web/components/FinanceRealBankAccounts.vue',
      'apps/web/components/EventAccommodationPanel.vue',
      'apps/web/components/EventAnnouncementsPanel.vue',
      'apps/web/components/CollaboratorsCard.vue',
      'apps/web/components/OrganisersPanel.vue',
      'apps/web/pages/builder/index.vue',
      'apps/web/pages/tags.vue',
      'apps/web/pages/custom-forms.vue',
      'apps/web/pages/calendar/index.vue',
      'apps/web/pages/youth/trackers/officers.vue',
      'apps/web/pages/youth/trackers/pocs.vue',
      'apps/web/pages/organiser/events/[id].vue',
    ]) {
      assert.match(codeOf(rel), /confirmAction\(/, `${rel} uses shared confirm`)
    }
  })

  it('high-impact mutation buttons guard against duplicate submits', () => {
    assert.match(codeOf('apps/web/components/FinanceRealWeekly.vue'), /actingKey/)
    assert.match(
      codeOf('apps/web/components/FinanceRealCashCertificate.vue'),
      /actingKey/,
    )
    assert.match(codeOf('apps/web/pages/leave.vue'), /decidingId/)
    assert.match(codeOf('apps/web/pages/leave.vue'), /leaveDeletingId/)
    assert.match(codeOf('apps/web/components/DepartmentPursePanel.vue'), /txActionBusy/)
    assert.match(codeOf('apps/web/pages/announcements/index.vue'), /saving\.value/)
    assert.match(codeOf('apps/web/pages/tasks/index.vue'), /saving\.value/)
  })
})
