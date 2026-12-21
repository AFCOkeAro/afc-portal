/**
 * AFC-1476 Dec 2026 batch 25 contract:
 * - Telegram profile tables group by zone (area) / branch (zone) with
 *   collapsible headings and per-group subtotal rows.
 * - Telegram dashboard shows menu tiles for all new Youth modules (purse,
 *   special programs, POCs, checklists, campus, trackers, etc.) and mirrors
 *   the web portal navigation so newly added modules appear automatically.
 * - Mini bootstrap/profile responses are no-store and the dashboard has a
 *   Refresh control so deployed changes are visible without stale caches.
 * - Badge printer guide explicitly answers Git (not required) and Node.js
 *   (still required) questions.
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

describe('Telegram profile zone/branch grouping with collapsible subtotals', () => {
  const app = codeOf('apps/web/pages/telegram/app.vue')

  it('groups rows by zone on area profiles and branch on zone profiles', () => {
    assert.match(app, /interface MiniProfileGroupRow/)
    assert.match(app, /collapsedProfileGroups/)
    assert.match(app, /function groupProfileRows/)
    assert.match(app, /profile\.kind === 'area'/)
    assert.match(app, /row\.zoneId \?\? row\.zoneName/)
    assert.match(app, /row\.branchId \?\? row\.branch/)
    assert.match(app, /function toggleProfileGroup/)
    assert.match(app, /function isProfileGroupCollapsed/)
    assert.match(app, /Tap a zone heading to collapse\/expand/)
  })

  it('renders collapsible zone headings and subtotal rows for every per-branch table', () => {
    for (const section of [
      'branches',
      'centres',
      'bscs',
      'workers',
      'blessings',
      'outreach',
      'events',
      'finance',
    ]) {
      assert.match(app, new RegExp(`toggleProfileGroup\\('${section}'`), section)
    }
    for (const group of [
      'branchGroups',
      'centreGroups',
      'bscGroups',
      'workerGroups',
      'blessingGroups',
      'outreachGroups',
      'eventGroups',
      'financeGroups',
    ]) {
      assert.match(app, new RegExp(`v-for="group in ${group}"`), group)
    }
    assert.match(app, /Subtotal — \{\{ group\.label \}\}/)
    assert.match(app, /sumGroupQuarters\(group\.rows, 'quarters'\)/)
    assert.match(app, /sumGroupField\(group\.rows, 'newcomers'\)/)
    assert.match(app, /averageGroupField\(group\.rows, 'avgAttendance'\)/)
    assert.match(app, /sumGroupField\(group\.rows, 'ministers'\)/)
    assert.match(app, /sumGroupField\(group\.rows, 'salvation'\)/)
    assert.match(app, /sumGroupField\(group\.rows, 'total'\)/)
    assert.match(app, /sumGroupField\(group\.rows, 'income'\)/)
    assert.match(app, /profileData\.value\?\.profile\.branchesDetails/)
    assert.match(app, /profileData\.value\?\.profile\.workers\.perBranch/)
    assert.match(app, /zoneId: string \| null/)
    assert.match(app, /zoneName: string \| null/)
  })
})

describe('Telegram dashboard portal module menu', () => {
  const catalog = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
  const app = codeOf('apps/web/pages/telegram/app.vue')

  it('lists the new Youth modules as visible dashboard tiles', () => {
    for (const label of [
      'Youth Dashboard',
      'Youth Profiles',
      'Youth Officers',
      'Youth Purse',
      'Special Programs',
      'Candidate Pipeline',
      'Exams (WAEC/UTME)',
      'School Leavers',
      'POCs',
      'Admissions',
      'Candidate Checklists',
      'Higher Education',
      'Corps Member',
      'Graduates',
      'Digital Skills',
      'MINDShift',
      'Book Club',
      'Campus Forum',
      'Careers & Entrepreneurship',
      'Campus Students',
      'Campus Attendance',
    ]) {
      assert.match(
        catalog,
        new RegExp(`label: '${label.replace(/[()/&]/g, '\\$&')}'`),
        label,
      )
    }
    for (const route of [
      '/youth/dashboard',
      '/youth/purse',
      '/youth/special-programs',
      '/youth/trackers/officers',
      '/youth/trackers/pocs',
      '/youth/trackers/checklists',
      '/youth/trackers/undergraduate',
      '/campus/students',
      '/campus/attendance',
    ]) {
      assert.match(catalog, new RegExp(route.replace(/\//g, '\\/')), route)
    }
  })

  it('mirrors web portal navigation groups so other/new modules appear automatically', () => {
    assert.match(catalog, /from '\.\.\/\.\.\/utils\/navigation'/)
    assert.match(catalog, /NAVIGATION_GROUPS/)
    assert.match(catalog, /webPortalSectionTiles/)
    assert.match(catalog, /for \(const item of NAVIGATION\)/)
    assert.match(catalog, /YOUTH_MODULE_LINKS/)
    assert.match(catalog, /`portal-\$\{group\.key\}`/)
    assert.match(catalog, /to: string/)
    assert.match(catalog, /tab: 'overview'/)
    assert.match(catalog, /to: tile\.to/)
  })

  it('opens portal tiles in Telegram and keeps mini data fresh', () => {
    assert.match(app, /to\?: string/)
    assert.match(app, /function openPortal\(path: string, title = 'Module'\)/)
    assert.match(app, /embeddedModule/)
    assert.match(
      app,
      /tile\.to\s*\?\s*openPortal\(tile\.to, tile\.label\)\s*:\s*openTile\(tile\.tab/,
    )
    assert.match(app, /↻ Refresh/)
    assert.match(app, /refreshFromDashboard/)
    const mini = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(
      mini,
      /setResponseHeader\(event, 'Cache-Control', 'no-store, max-age=0'\)/,
    )
    const profile = codeOf('apps/web/server/api/telegram/mini/profile.get.ts')
    assert.match(
      profile,
      /setResponseHeader\(event, 'Cache-Control', 'no-store, max-age=0'\)/,
    )
  })
})

describe('Badge printer guide Node.js / Git answers', () => {
  it('states Git is not required and Node.js 18+ is still required', () => {
    const doc = read('docs/xp-450b-badge-printer-setup.md')
    assert.match(doc, /\*\*Do I need Git\?\*\* No\./)
    assert.match(doc, /\*\*Do I need Node\.js\?\*\* Yes\./)
    assert.match(doc, /Node\.js 18\+/)
    assert.match(doc, /api\/print-agent\.mjs/)
  })
})
