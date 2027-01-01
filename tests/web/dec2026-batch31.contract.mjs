/**
 * AFC-1476 Dec 2026 batch 31 contract:
 * - Registration Desk is recognised as a built-in role even though its
 *   Directus display name has a space, and role overrides resolve both the
 *   staff slug and the legacy display-name key.
 * - Section blocks hide every group (including Telegram mobile tiles), a
 *   shared lookup grant (branches:read) does not conjure a menu group, and
 *   Registration Desk keeps its badge scanner even when Events is hidden.
 * - Overview cards on the Telegram dashboard are gated by the same
 *   permissions as their modules.
 * - Mobile responsiveness foundation: overflow guards, 16px mobile inputs,
 *   responsive shell padding/headers, scrollable tables and 2-column phone
 *   stat rows.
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

describe('Registration Desk role and override resolution', () => {
  it('recognises Registration Desk as a built-in Directus role name', () => {
    const grants = codeOf('apps/web/server/utils/custom-grants.ts')
    assert.match(grants, /'Registration Desk',/)
    assert.match(
      grants,
      /return \(\s*isBuiltInRole\(name\) \|\|\s*SEEDED_DIRECTUS_ROLE_NAMES\.includes\(name\) \|\|\s*staffRoleForDirectusRoleName\(name\) !== null\s*\)/,
    )
  })

  it('resolves override rows stored under either slug or display name', () => {
    const grants = codeOf('apps/web/server/utils/custom-grants.ts')
    assert.match(grants, /export function overrideRoleKeys/)
    assert.match(grants, /function canonicalOverrideRoleKey/)
    assert.match(grants, /role_key: \{ _in: keys\.length > 0 \? keys : \[staffRole\] \}/)
    assert.match(grants, /role_key: canonicalOverrideRoleKey\(staffRole\) \|\| staffRole/)
    assert.match(grants, /for \(const row of rows\)[\s\S]{0,120}method: 'DELETE'/)
  })

  it('keeps the scanner available when the Events section is blocked', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /export function canIgnoringSections/)
    assert.match(
      portal,
      /if \(!collectionAllowedBySections\(scope, collection\)\) return false\s*\n\s*return canIgnoringSections/,
    )
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /canIgnoringSections\(scope, 'events', 'read'\)/)
    assert.match(access, /canSection\(scope, 'profile'\) && Boolean\(profileUnit/)
  })
})

describe('Telegram sections and overview obey role permissions', () => {
  it('blocked sections hide all tiles and lookup-only grants do not create groups', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /if \(!sectionAllowed\) continue/)
    assert.doesNotMatch(sections, /section\.key === 'worship' && mobileTiles\.length > 0/)
    assert.match(sections, /const hasTrigger = NAVIGATION\.some/)
    assert.match(sections, /item\.groupTrigger !== false/)
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Map',[\s\S]{0,120}groupTrigger: false/)
  })

  it('mini API gates overview data and profile units by the computed permissions', () => {
    const mini = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(
      mini,
      /canViewAttendanceOverview = miniAccess\?\.canViewAttendanceOverview/,
    )
    assert.match(mini, /canViewEventsOverview = miniAccess\?\.canViewEventsOverview/)
    assert.match(mini, /canViewReportsOverview = miniAccess\?\.canViewReportsOverview/)
    assert.match(mini, /canViewReportsOverview\s*\n?\s*\? directusFetch/)
    assert.match(mini, /canSubmitFeedback\s*\n?\s*\? directusFetch/)
    assert.match(mini, /profileUnit: miniAccess\?\.canViewProfile/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /v-if="data\.permissions\.canViewAttendanceOverview"/)
    assert.match(app, /v-if="data\.permissions\.canViewEventsOverview"/)
    assert.match(app, /v-if="data\.permissions\.canViewReportsOverview"/)
  })
})

describe('site-wide mobile responsiveness foundations', () => {
  it('guards page width, wraps long strings and keeps mobile inputs at 16px', () => {
    const css = read('apps/web/assets/css/main.css')
    assert.match(css, /overflow-x: clip/)
    assert.match(css, /overflow-wrap: break-word/)
    assert.match(css, /pre,\s*\n\s*code \{\s*\n\s*overflow-wrap: anywhere/)
    assert.match(css, /font-size: 16px !important/)
    assert.match(css, /img,\s*\n\s*video,\s*\n\s*canvas,\s*\n\s*svg/)
  })

  it('uses mobile-first shell padding, wrapping headers and fitting banners', () => {
    const staff = codeOf('apps/web/layouts/default.vue')
    assert.match(
      staff,
      /<main id="main-content" tabindex="-1" class="min-w-0 flex-1 p-3 sm:p-5 lg:p-8">/,
    )
    assert.match(staff, /fixed bottom-4 left-4 right-4/)
    assert.match(staff, /overflow-x-hidden/)
    const member = codeOf('apps/web/layouts/member.vue')
    assert.match(member, /flex-wrap items-center justify-between gap-2 p-3/)
    assert.match(member, /p-3 sm:p-4/)
    const publicLayout = read('apps/web/layouts/public.vue')
    assert.match(publicLayout, /px-4 py-6 sm:px-5 sm:py-8/)
    const pageHeader = read('apps/web/components/PageHeader.vue')
    assert.match(pageHeader, /text-xl font-semibold tracking-tight[^\n]*sm:text-2xl/)
    const sectionNav = read('apps/web/components/SectionNav.vue')
    assert.match(sectionNav, /-mx-3[^\n]*sm:-mx-5/)
  })

  it('keeps Telegram tiles/iframe fluid and wraps the remaining tables', () => {
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /min-h-screen overflow-x-hidden/)
    assert.match(app, /min-\[340px\]:grid-cols-2/)
    assert.match(app, /break-words text-sm font-semibold/)
    assert.match(app, /h-\[calc\(100dvh-190px\)\] min-h-\[420px\]/)
    const peopleDashboard = read('apps/web/pages/people/dashboard.vue')
    assert.match(peopleDashboard, /overflow-x-auto/)
    const imports = read('apps/web/pages/imports.vue')
    assert.match(imports, /max-h-64 overflow-auto/)
    const household = read('apps/web/pages/households/[id].vue')
    assert.match(household, /v-else class="overflow-x-auto"/)
  })

  it('collapses four-column stat/filter rows to two columns on phones', () => {
    for (const rel of [
      'apps/web/pages/campus/students/[id].vue',
      'apps/web/pages/celebrations/index.vue',
      'apps/web/pages/welfare/[id].vue',
      'apps/web/pages/attendance/[id].vue',
      'apps/web/components/FinanceRecordsView.vue',
      'apps/web/components/AttendanceReportView.vue',
      'apps/web/components/FinanceReturnsView.vue',
      'apps/web/components/FinanceSummaryView.vue',
    ]) {
      assert.match(read(rel), /grid-cols-2[^\n]*sm:grid-cols-4/, rel)
    }
    assert.match(
      read('apps/web/pages/people/[id].vue'),
      /grid-cols-2 gap-2 border-t border-gray-100 pt-3 text-center sm:grid-cols-4/,
    )
  })
})
