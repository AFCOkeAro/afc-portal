/**
 * Restructure Phase 1 contract — top-level navigation shell.
 *
 * The approved menu order is fixed: Dashboard, Church Office, Events,
 * Reports, Sunday School, Finance, People, Welfare, Outreach & AVS,
 * Departments & Groups, Youth, Admin. Every hub has one canonical page and
 * SectionHubTabs renders its tabs from NAVIGATION, so the group keys must
 * line up between the two modules.
 *
 * Run: node --test tests/web/restructure-phase1.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

const NAV = 'apps/web/utils/navigation.ts'
const HUB = 'apps/web/components/SectionHubTabs.vue'

const EXPECTED_GROUPS = [
  ['dashboard', 'Dashboard'],
  ['office', 'Church Office'],
  ['events', 'Events'],
  ['reports', 'Reports'],
  ['sunday_school', 'Sunday School'],
  ['finance', 'Finance'],
  ['people', 'People'],
  ['welfare', 'Welfare'],
  ['outreach', 'Outreach & AVS'],
  ['departments', 'Departments & Groups'],
  ['youth', 'Youth'],
  ['admin', 'Admin'],
]

describe('restructure Phase 1: fixed top-level navigation', () => {
  it('renders the 12 approved groups in the approved order', () => {
    const src = codeOf(NAV)
    const start = src.indexOf('export const NAVIGATION_GROUPS')
    const end = src.indexOf('export const NAVIGATION:', start)
    const block = src.slice(start, end)
    const found = [...block.matchAll(/key: '([a-z_]+)',\s*\n\s*label: '([^']+)'/g)].map(
      (m) => [m[1], m[2]],
    )
    assert.deepEqual(found, EXPECTED_GROUPS)
  })

  it('every NAVIGATION entry uses a declared group', () => {
    const src = codeOf(NAV)
    const allowed = new Set(EXPECTED_GROUPS.map(([key]) => key))
    const used = [...src.matchAll(/group: '([a-z_]+)'/g)].map((m) => m[1])
    for (const key of used) {
      assert.ok(allowed.has(key), `nav group ${key} is declared`)
    }
  })

  it('SectionHubTabs mirrors every group dashboard route', () => {
    const src = codeOf(HUB)
    for (const [key] of EXPECTED_GROUPS) {
      assert.match(src, new RegExp(`${key}: '/`), `hub route for ${key}`)
    }
  })

  it('has hub pages for Reports, standalone Schedule and Event Finance', () => {
    assert.ok(exists('apps/web/pages/reports/index.vue'))
    assert.ok(exists('apps/web/pages/events/schedule.vue'))
    assert.ok(exists('apps/web/pages/finance/event-finance.vue'))
    assert.match(codeOf('apps/web/pages/reports/index.vue'), /group="reports"/)
    assert.match(
      codeOf('apps/web/pages/events/schedule.vue'),
      /group="events" active="\/events\/schedule"/,
    )
    assert.match(
      codeOf('apps/web/pages/finance/event-finance.vue'),
      /group="finance" active="\/finance\/event-finance"/,
    )
  })

  it('labels Event Drive separately from participant Resources', () => {
    const nav = codeOf(NAV)
    assert.match(nav, /label: 'Event Drive',\s*\n\s*to: '\/events\/documents'/)
    assert.doesNotMatch(nav, /label: 'Documents',\s*\n\s*to: '\/events\/documents'/)
    const library = codeOf('apps/web/components/DocumentsLibrary.vue')
    assert.match(library, /Event Drive — planning files/)
    assert.match(library, /separate from participant Resources/)
  })

  it('surfaces Teachers Conference and Kiosk under Sunday School', () => {
    const nav = codeOf(NAV)
    for (const to of ['/sunday-school/teachers-conference', '/sunday-school/kiosk']) {
      const at = nav.indexOf(`to: '${to}'`)
      assert.ok(at !== -1, `${to} nav entry exists`)
      const slice = nav.slice(Math.max(0, at - 160), at + 200)
      assert.match(slice, /group: 'sunday_school'/)
    }
  })

  it('shares the Map tab in the People hub', () => {
    const tabs = codeOf('apps/web/components/PeopleHubTabs.vue')
    assert.match(tabs, /label: 'Map', to: '\/map'/)
    assert.match(codeOf('apps/web/pages/map.vue'), /group="office" active="\/map"/)
  })

  it('keeps the Telegram mini-app legacy section mapping valid', () => {
    const src = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(src, /worship: 'sunday_school'/)
    assert.doesNotMatch(src, /worship: 'worship'/)
  })
})
