/**
 * AFC-1476 Dec 2026 batch 35 contract:
 * - Badge scanner moves into the event organiser section for writable
 *   registration (preselecting the event) instead of a separate section.
 * - Event resource visibility/status can be edited by organisers with
 *   resources write access and by event resource managers.
 * - Youth modules are hidden from positional branch/zonal pastors; active
 *   youth officers get scoped Youth modules and read-only organiser event
 *   sections without an Admin role.
 * - Attendance separates Adult Sunday School from Elementary Sunday School,
 *   filters class rows by level, and adds an Elementary Combined class option.
 * - Branch-pastor scope wins over youth-officer/stale area scope.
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

describe('Badge scanner lives inside the event organiser section', () => {
  it('adds a scanner tile with preselected event and hides the standalone duplicate', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /scannerEventId\?: string/)
    assert.match(sections, /access\.organiserRegistrationEventIds\.includes\(event\.id\)/)
    assert.match(sections, /tab: 'scanner',\s*\n\s*scannerEventId: event\.id/)
    assert.match(
      sections,
      /\.\.\.\(tile\.scannerEventId \? \{ scannerEventId: tile\.scannerEventId \} : \{\}\)/,
    )
    assert.match(sections, /const organiserHasScanner = organiserSections\.some/)
    assert.match(
      sections,
      /section\.key === 'registration' &&\s*\n?\s*organiserHasScanner &&\s*\n?\s*!access\.staffScanBadges/,
    )
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /function openTile\(tab: MiniTab, scannerEvent\?: string\)/)
    assert.match(
      app,
      /if \(tab === 'scanner' && scannerEvent\) scannerEventId\.value = scannerEvent/,
    )
    assert.match(app, /openTile\(tile\.tab, tile\.scannerEventId\)/)
  })
})

describe('Resource visibility and status are editable after creation', () => {
  it('ships an organiser PATCH route for resources', () => {
    const rel =
      'apps/web/server/api/organiser/events/[id]/resources/[resourceId].patch.ts'
    assert.ok(existsSync(path.join(root, rel)))
    const route = codeOf(rel)
    assert.match(route, /getOrganiserEventAccess\(event, id\)/)
    assert.match(
      route,
      /requireOrganiserArea\(access\.areas, 'resources', access\.readOnly\)/,
    )
    assert.match(route, /STATUSES = \['pending', 'approved', 'rejected'\]/)
    assert.match(route, /patch\.status = status/)
    assert.match(route, /patch\.visibility = nextVisibility/)
    assert.match(route, /patch\.allowed_roles = nextRoles/)
    assert.match(route, /method: 'PATCH'/)
    const getter = codeOf('apps/web/server/api/organiser/events/[id].get.ts')
    assert.match(getter, /visibility,allowed_roles/)
  })

  it('exposes status/visibility controls in organiser and event resource UIs', () => {
    const organiser = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.match(organiser, /RESOURCE_VISIBILITY_OPTIONS/)
    assert.match(organiser, /RESOURCE_STATUS_OPTIONS/)
    assert.match(organiser, /updateResourceVisibility/)
    assert.match(organiser, /updateResourceStatus/)
    assert.match(organiser, /updateOrganiserResource/)
    assert.match(
      organiser,
      /api\.patch\(`\/api\/organiser\/events\/\$\{id\}\/resources\/\$\{row\.id\}`/,
    )
    const library = codeOf('apps/web/components/ResourceLibrary.vue')
    assert.match(library, /EDIT_VISIBILITY_OPTIONS/)
    assert.match(library, /async function updateVisibility/)
    assert.match(library, /await api\.patch\(`\/api\/events\/resources\/\$\{item\.id\}`/)
    assert.match(library, /label="Unpublish"/)
    const staffPatch = codeOf('apps/web/server/api/events/resources/[id].patch.ts')
    assert.match(staffPatch, /parsed\.data\.status === 'pending'/)
    const schema = codeOf('packages/shared/src/schemas/operations.ts')
    assert.match(schema, /status: z\.enum\(\['pending', 'approved', 'rejected'\]\)/)
  })
})

describe('Youth modules and youth-officer positional access', () => {
  it('hides Youth from positional branch pastors and allows youth officers/area overseer', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /isYouthOfficer: boolean/)
    assert.match(access, /\/items\/youth_officers/)
    assert.match(access, /isYouthOfficer = officerRows\.length > 0/)
    assert.match(access, /const officerAreas = \[/)
    assert.match(access, /readOnly: new Set<string>\(officerAreas\)/)
    assert.match(
      access,
      /const leaderYouth =\s*\n?\s*!hasExplicitCustomRole &&\s*\n?\s*canSection\(scope, 'youth'\) &&\s*\n?\s*leaderLevel !== 'branch' &&\s*\n?\s*\(isYouthOfficer \|\| leaderLevel === 'area'\)/,
    )
    assert.match(access, /isYouthOfficer\s*\n?\s*\? 'Youth officer'/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /!access\.isPastorLeader/)
    assert.match(sections, /function youthBlockedForPastor/)
  })

  it('prioritises church leadership pointers over youth-officer scope', () => {
    const recipients = codeOf('apps/web/server/utils/telegram-recipients.ts')
    assert.match(recipients, /if \(overseenArea\?\.id\)[\s\S]{0,900}if \(ledZone\?\.id\)/)
    assert.match(
      recipients,
      /if \(ledZone\?\.id\)[\s\S]{0,900}if \(pastoredBranch\?\.id\)/,
    )
    assert.match(
      recipients,
      /if \(pastoredBranch\?\.id\)[\s\S]{0,900}if \(areaOfficer\?\.area\)/,
    )
    const hints = codeOf('apps/web/server/utils/person-scope.ts')
    assert.match(hints, /if \(\(areas\.data \?\? \[\]\)\.length > 0\)/)
    assert.match(
      hints,
      /if \(\(branches\.data \?\? \[\]\)\.length > 0\)[\s\S]{0,1200}const officerArea/,
    )
  })

  it('member sessions derive scope from live leadership hints, not stale area fields', () => {
    for (const rel of [
      'apps/web/server/api/auth/login.post.ts',
      'apps/web/server/utils/telegram-portal-session.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /isMemberOnlyStaffRoles/)
      assert.match(src, /const memberOnly = isMemberOnlyStaffRoles/)
      assert.match(src, /const branchIds = memberOnly \? \[\]/)
      assert.match(src, /const zoneIds = memberOnly \? \[\]/)
    }
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /const memberOnlySession = roles\.every/)
    assert.match(portal, /resolvePersonScopeHints\(/)
    assert.match(
      portal,
      /if \(hints\.branchId\) \{\s*\n\s*branchIds = \[hints\.branchId\]/,
    )
  })
})

describe('Adult and Elementary Sunday School attendance split', () => {
  it('renames services and splits class rows by level', () => {
    const weekly = codeOf('apps/web/server/utils/attendance-weekly.ts')
    assert.match(weekly, /label: 'Adult Sunday School'/)
    assert.match(weekly, /label: 'Elementary Sunday School'/)
    assert.match(weekly, /sessionName: 'Adult Sunday School'/)
    assert.match(weekly, /sessionName: 'Elementary Sunday School'/)
    for (const rel of [
      'apps/web/server/api/attendance/sheets/catalogues.get.ts',
      'apps/web/server/api/attendance/sheets/index.get.ts',
      'apps/web/server/api/telegram/mini/attendance/options.get.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /fields: 'id,class_name,level'/, rel)
      assert.match(src, /level:/, rel)
    }
    const weeklyPage = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weeklyPage, /c\.level !== 'elementary'/)
    assert.match(weeklyPage, /c\.level === 'elementary'/)
    assert.match(weeklyPage, /label: 'Adult Sunday School'/)
    assert.match(weeklyPage, /label: 'Elementary Sunday School'/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /<option value="sunday_school">Adult Sunday School<\/option>/)
    assert.match(app, /<option value="elementary">Elementary Sunday School<\/option>/)
    assert.match(app, /cls\.level !== 'elementary'/)
    assert.match(app, /cls\.level === 'elementary'/)
  })

  it('adds a Combined class option for Elementary in weekly and Telegram attendance', () => {
    const schema = codeOf('packages/shared/src/schemas/attendance-weekly.ts')
    assert.match(schema, /combined_class: z\.boolean\(\)\.optional\(\)/)
    const weekly = codeOf('apps/web/pages/attendance/weekly/index.vue')
    assert.match(weekly, /function setCombinedElementary/)
    assert.match(weekly, /aria-label="Combined Elementary class"/)
    assert.match(weekly, /Combined class/)
    assert.match(weekly, /combined_class: s\.service_key === 'elementary'/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /combined_class: false/)
    assert.match(app, /attendanceForm\.combined_class/)
    assert.match(app, /Combined class \(record one Combined Elementary class row\)/)
    assert.match(
      app,
      /combined_class:\s*\n?\s*attendanceForm\.service_key === 'elementary'/,
    )
    const route = codeOf('apps/web/server/api/telegram/mini/attendance.post.ts')
    assert.match(route, /combined_class: z\.boolean\(\)\.optional\(\)/)
    assert.match(route, /sessionName: 'Elementary Sunday School'/)
  })
})
