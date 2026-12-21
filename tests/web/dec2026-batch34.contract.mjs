/**
 * AFC-1476 Dec 2026 batch 34 contract:
 * - Event organisers see their assigned programme areas in Telegram
 *   (details, schedule, speakers, resources, budget, registration) with each
 *   tile opening the organiser workspace at the matching tab.
 * - Branch pastors, zonal pastors and area overseers gain scoped Telegram
 *   ministry access from hierarchy pointers without an Admin-created role:
 *   attendance, newcomers, youth report/coverage, quarterly report, events
 *   overview and reports overview (still respecting section blocks).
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

describe('Telegram event organiser areas and workspace tiles', () => {
  it('loads all collaborator areas/read-only flags and event metadata', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /export interface TelegramOrganiserEvent/)
    assert.match(access, /organiserEvents: TelegramOrganiserEvent\[\]/)
    assert.match(access, /const collaboratorAreas = new Map</)
    assert.match(access, /isCollaboratorArea\(area\)/)
    assert.match(access, /isCollaboratorArea\(ro\)|readOnly\.add\(area\)/)
    assert.match(access, /writableRegistrationEventIds/)
    assert.match(access, /assignment\?\.areas\.has\('registration'\)/)
    assert.match(access, /!assignment\.readOnly\.has\('registration'\)/)
    assert.match(access, /organiserRegistrationEventIds\.push\(eventId\)/)
    assert.match(access, /fields: 'id,title,start_at,end_at,status,location,branch'/)
    assert.match(access, /readOnlyAreas: \[\.\.\.assignment\.readOnly\]/)
    assert.match(access, /organiserEvents,/)
  })

  it('renders organiser sections with one tile per granted area', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /const ORGANISER_TILE_DEFS/)
    for (const label of [
      'Programme details',
      'Schedule & sessions',
      'Speakers',
      'Resources',
      'Budget & expenses',
      'Registrations & check-in',
    ]) {
      assert.match(sections, new RegExp(`label: '${label}'`), label)
    }
    assert.match(sections, /function organiserEventSections/)
    assert.match(sections, /for \(const event of access\.organiserEvents \?\? \[\]\)/)
    assert.match(
      sections,
      /to: `\/organiser\/events\/\$\{event\.id\}\?tab=\$\{entry\.tab\}`/,
    )
    assert.match(sections, /read only/)
    assert.match(sections, /const organiserSections = organiserEventSections\(access\)/)
    assert.match(
      sections,
      /if \(organiserSections\.length > 0\) sections\.push\(\.\.\.organiserSections\)/,
    )
    assert.match(sections, /if \(memberOnlyAccount\) return sections/)
  })

  it('opens the organiser workspace at the requested tab from Telegram', () => {
    const page = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.match(page, /route\.query\.tab/)
    assert.match(page, /const activeTab = ref\(/)
    assert.match(page, /: 'overview'/)
  })
})

describe('Positional Telegram access for pastor / zonal pastor / area overseer', () => {
  it('derives the leader level from hierarchy pointers without an Admin role', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /export type TelegramLeaderLevel/)
    assert.match(access, /row\.pastor/)
    assert.match(access, /row\.leader/)
    assert.match(access, /row\.overseer/)
    assert.match(access, /const leaderLevel: TelegramLeaderLevel \| null = leadsArea/)
    assert.match(access, /const isPastorLeader = leaderLevel !== null/)
    assert.match(access, /leaderLabel =/)
    assert.match(access, /'Area overseer'/)
    assert.match(access, /'Zonal pastor'/)
    assert.match(access, /'Branch pastor'/)
    assert.match(access, /leaderLevel,/)
    assert.match(access, /leaderLabel,/)
  })

  it('grants scoped ministry modules while respecting section blocks', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(
      access,
      /const leaderUsher = leaderLevel !== null && canSection\(scope, 'usher'\)/,
    )
    assert.match(
      access,
      /const leaderYouth = leaderLevel !== null && canSection\(scope, 'youth'\)/,
    )
    assert.match(
      access,
      /const leaderOffice = leaderLevel !== null && canSection\(scope, 'office'\)/,
    )
    assert.match(
      access,
      /const leaderEvents = leaderLevel !== null && canSection\(scope, 'events'\)/,
    )
    assert.match(access, /const canSubmitYouthReport =\s*\n?\s*leaderYouth \|\|/)
    assert.match(access, /const canSubmitAttendance =\s*\n?\s*leaderUsher \|\|/)
    assert.match(access, /const canSubmitQuarterlyReport =[\s\S]{0,160}leaderOffice \|\|/)
    assert.match(access, /const canViewCoverage =\s*\n?\s*leaderYouth \|\|/)
    assert.match(access, /const canManageNewcomers = leaderUsher \|\|/)
    assert.match(access, /const canCreateNewcomer = leaderUsher \|\|/)
    assert.match(access, /const canLogNewcomerFollowUp =\s*\n?\s*leaderUsher \|\|/)
    assert.match(access, /const canAdvanceNewcomerJourney =\s*\n?\s*leaderUsher \|\|/)
    assert.match(access, /const canViewEventsOverview = leaderEvents \|\|/)
    assert.match(access, /const canViewReportsOverview =\s*\n?\s*leaderYouth \|\|/)
    // The positional path does not silently turn into badge scanning.
    assert.match(
      access,
      /const canScanBadges = staffScanBadges \|\| organiserRegistrationEventIds\.length > 0/,
    )
    // Leaders still pass the member-only section gate so their native tiles render.
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /!access\.isPastorLeader/)
  })
})
