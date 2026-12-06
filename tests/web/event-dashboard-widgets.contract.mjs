/**
 * AFC-1403 event dashboard contract tests.
 *
 * The Reports tab grows a Dashboard subtab: one server-aggregated payload
 * per event (team allocation, accommodation occupancy, communications per
 * platform and status, registration vs check-in, age-group and gender
 * breakdowns, invitations and flyers). Pure node:test reading the real
 * modules — pins the aggregation contract, the invite capability gate, the
 * event link on logged sends, and the UI widgets.
 *
 * Run: node --test tests/web/event-dashboard-widgets.contract.mjs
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

const ROUTE = 'apps/web/server/api/events/[id]/dashboard.get.ts'
const PAGE = 'apps/web/pages/events/[id].vue'

describe('event dashboard route: one aggregated payload, scoped reads', () => {
  const src = codeOf(ROUTE)

  it('scope-checks the event and requires the events read grant', () => {
    assert.match(src, /findScopedItem/)
    assert.match(src, /eventScopeFilter\(scope\)/)
    assert.match(src, /requireCan\(scope, 'events', 'read'\)/)
  })

  it('aggregates teams with assignment counts and the unassigned remainder', () => {
    assert.match(src, /event_teams/)
    assert.match(src, /member_count|assigned/)
    assert.match(src, /unassigned/)
  })

  it('reports accommodation occupancy per room with totals', () => {
    assert.match(src, /loadAccommodation/)
    assert.match(src, /allocated/)
    assert.match(src, /capacity/)
  })

  it('counts communications per platform and status for the event only', () => {
    assert.match(src, /communication_recipients/)
    assert.match(src, /event: \{ _eq: eventId \}/)
    assert.match(src, /byChannel/)
    assert.match(src, /byStatus/)
  })

  it('counts registrations, check-ins, age groups and linked genders', () => {
    assert.match(src, /registration_status/)
    assert.match(src, /age_group/)
    assert.match(src, /gender/)
    assert.match(src, /attended/)
  })

  it('gates invitations and flyers on the invite read capability', () => {
    assert.match(src, /inviteCapabilities\(scope\.role\)\.read/)
    assert.match(src, /event_invites/)
    assert.match(src, /event_flyer_generations/)
  })
})

describe('logged sends carry their event for the dashboard', () => {
  it('the writer stamps the event on every header', () => {
    const src = codeOf('apps/web/server/utils/communication-log.ts')
    assert.match(src, /event\?: string \| null/)
    assert.match(src, /nullIfBlank\(input\.event\)/)
  })

  it('ticket sends resolve the event from the registration row', () => {
    const src = codeOf('apps/web/server/utils/ticket-send.ts')
    assert.match(src, /event: row\.event \?\? eventRow\.id/)
  })

  it('the public registration hook passes the form event', () => {
    const src = codeOf('apps/web/server/api/register.post.ts')
    assert.match(src, /eventId: form\.event/)
  })

  it('segment sends resolve the event row', () => {
    const src = codeOf('apps/web/server/api/events/[id]/registrations/message.post.ts')
    assert.match(src, /event: eventRow\.id/)
  })

  it('history filters by event through the header link', () => {
    const src = codeOf('apps/web/server/api/communications/history.get.ts')
    assert.match(src, /event: \{ _eq: eventId \}/)
  })
})

describe('dashboard UI: first subtab with the requested widgets', () => {
  const src = codeOf(PAGE)

  it('lists Dashboard first among the report subtabs', () => {
    const order = src.indexOf("'Dashboard'")
    assert.ok(order !== -1, 'Dashboard subtab exists')
    assert.ok(order < src.indexOf("'Attendance'"), 'Dashboard sorts first')
  })

  it('renders team allocation, accommodation, comms, check-in, demographics and invites', () => {
    assert.match(src, /Team allocation/)
    assert.match(src, /Accommodation/)
    assert.match(src, /Registration vs check-in/)
    assert.match(src, /Communications/)
    assert.match(src, /Who is coming/)
    assert.match(src, /Invitations & flyers/)
    assert.match(src, /\/communications\/history/)
  })

  it('opens on the Dashboard subtab', () => {
    assert.match(src, /reportSubtab.*'Dashboard'|"Dashboard".*reportSubtab/)
  })
})
