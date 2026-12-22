/**
 * AFC-1476 Dec 2026 batch 49 contract:
 * - Telegram attendees (linked person registered for a published/closed event)
 *   can see public resources, scan another participant's badge to save their
 *   contact to the phone, submit event feedback, and follow live event
 *   announcements/updates (polling + organizer composer/push).
 * - Migration 0256 adds event_announcements, allows telegram feedback source
 *   and the announcements event collaborator area.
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
const exists = (rel) => existsSync(path.join(root, rel))

const MIGRATION =
  'services/directus/schema/migrations/20261222_0256_event_announcements.sql'
const DOWN =
  'services/directus/schema/migrations/rollback/20261222_0256_event_announcements.down.sql'

describe('Event announcements migration and attendee event access', () => {
  it('ships migration 0256 with announcements, telegram source and collaborator area', () => {
    assert.ok(exists(MIGRATION))
    assert.ok(exists(DOWN))
    assert.ok(exists('tests/db/187_event_announcements.sql'))
    const sql = codeOf(MIGRATION)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS event_announcements/)
    assert.match(sql, /category IN \('update', 'session', 'meal', 'urgent', 'general'\)/)
    assert.match(
      sql,
      /GRANT SELECT, INSERT, UPDATE, DELETE ON event_announcements TO directus_app/,
    )
    assert.match(sql, /source IN \('form', 'whatsapp', 'telegram'\)/)
    assert.match(sql, /"registration", "announcements"/)
    assert.match(sql, /'event_announcements', 'body'/)
    const down = codeOf(DOWN)
    assert.match(down, /refusing to roll back event announcements/)
    assert.match(down, /refusing to roll back telegram feedback source/)
    assert.match(down, /DROP TABLE IF EXISTS event_announcements/)
  })

  it('loads attendee events only for the linked person and non-cancelled registrations', () => {
    const helper = codeOf('apps/web/server/utils/event-attendee.ts')
    assert.match(helper, /export async function loadAttendeeEvents/)
    assert.match(
      helper,
      /registration_status: \{ _in: \['confirmed', 'attended', 'no_show'\] \}/,
    )
    assert.match(helper, /person: \{ _eq: personId \}/)
    assert.match(helper, /status: \{ _in: \['published', 'closed'\] \}/)
    assert.match(helper, /export async function findAttendeeEventAccess/)
    assert.match(
      helper,
      /if \(!eventRow \|\| !\['published', 'closed'\]\.includes\(String\(eventRow\.status \?\? ''\)\)\)/,
    )
  })

  it('adds attendee events/permissions and the attendee section before member-only return', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /attendeeEvents: AttendeeEventSummary\[\]/)
    assert.match(access, /loadAttendeeEvents\(event, token, recipient\.personId\)/)
    assert.match(access, /attendeeEvents,/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /function attendeeEventSection/)
    assert.match(sections, /key: 'attendee'/)
    assert.match(sections, /label: 'Live updates'/)
    assert.match(sections, /label: 'Resources'/)
    assert.match(sections, /label: 'Scan contact'/)
    assert.match(sections, /key: 'attendee_feedback'/)
    assert.match(sections, /sections\.unshift\(attendeeSectionDef\)/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /data\.value\?\.attendeeEvents/)
  })
})

describe('Attendee public resources, badge contact scan, feedback and live updates', () => {
  it('serves approved public resources and proxies files only for registered events', () => {
    const list = codeOf('apps/web/server/api/telegram/mini/attendee/resources.get.ts')
    assert.match(list, /findAttendeeEventAccess/)
    assert.match(list, /status: \{ _eq: 'approved' \}/)
    assert.match(list, /visibility: \{ _eq: 'public' \}/)
    const file = codeOf(
      'apps/web/server/api/telegram/mini/attendee/resources/file.get.ts',
    )
    assert.match(file, /findAttendeeEventAccess/)
    assert.match(file, /file_id: \{ _eq: file \}/)
    assert.match(file, /visibility: \{ _eq: 'public' \}/)
    assert.match(file, /content-disposition/)
  })

  it('resolves another participant contact from a scanned badge within the same event', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/attendee/contact.post.ts')
    assert.match(route, /verifyTelegramMiniRequest/)
    assert.match(route, /findAttendeeEventAccess/)
    assert.match(route, /ticket_code: \{ _icontains: code \}/)
    assert.match(route, /event: \{ _eq: form\.event \}/)
    assert.match(
      route,
      /registration_status: \{ _in: \['confirmed', 'attended', 'no_show'\] \}/,
    )
    assert.match(route, /participant_not_found/)
    const helper = codeOf('apps/web/server/utils/event-attendee.ts')
    assert.match(helper, /alternate_phone/)
    assert.match(helper, /is_self:/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /submitAttendeeContact/)
    assert.match(page, /saveAttendeeContact/)
    assert.match(page, /BEGIN:VCARD/)
    assert.match(page, /Save contact to phone/)
    assert.match(page, /startAttendeeCamera/)
    assert.match(page, /attendeeEventId/)
  })

  it('allows registered attendees to submit feedback and widens source to telegram', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/feedback.post.ts')
    assert.match(route, /findAttendeeEventAccess/)
    assert.match(route, /const isAttendee = Boolean\(attendeeContext\)/)
    assert.match(route, /if \(!access\.canSubmitFeedback && !isAttendee\)/)
    assert.match(route, /!isAttendee && !miniBranchInScope/)
    assert.match(route, /attendeeRegistrationId/)
    assert.match(route, /registration: attendeeRegistrationId/)
    assert.match(route, /ticket_code: attendeeContext\?\.registration\.ticket_code/)
    assert.match(route, /source: 'telegram'/)
    const mini = codeOf('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /feedbackSourceRows/)
    assert.match(mini, /attendeeEvents: miniAccess\?\.attendeeEvents \?\? \[\]/)
  })

  it('polls active event announcements and public sessions for attendees', () => {
    const route = codeOf('apps/web/server/api/telegram/mini/attendee/updates.get.ts')
    assert.match(route, /findAttendeeEventAccess/)
    assert.match(route, /\/items\/event_announcements/)
    assert.match(route, /is_active: \{ _eq: true \}/)
    assert.match(route, /published_at: \{ _lte: nowIso \}/)
    assert.match(route, /expires_at: \{ _null: true \}/)
    assert.match(route, /\/items\/attendance_sessions/)
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /loadAttendeeUpdates/)
    assert.match(page, /startAttendeeUpdatesPolling/)
    assert.match(page, /setInterval/)
    assert.match(page, /Live event updates/)
    assert.match(page, /Event resources/)
    assert.match(page, /openAttendeeResource/)
  })

  it('lets event organisers publish announcements and pushes linked attendees', () => {
    const post = codeOf('apps/web/server/api/organiser/events/[id]/announcements.post.ts')
    assert.match(post, /requireOrganiserArea\(access\.areas, 'announcements'/)
    assert.match(post, /\/items\/event_announcements/)
    assert.match(post, /notifyTelegramPeople/)
    assert.match(post, /telegramPortalLink\(event, '\/telegram\/app'\)/)
    assert.match(post, /notified/)
    const get = codeOf('apps/web/server/api/organiser/events/[id].get.ts')
    assert.match(get, /areas\.includes\('announcements'\)/)
    assert.match(get, /announcements,/)
    const page = codeOf('apps/web/pages/organiser/events/[id].vue')
    assert.match(page, /Publish announcement/)
    assert.match(page, /Next session is starting now/)
    assert.match(page, /\/announcements/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /area: 'announcements'/)
    assert.match(sections, /label: 'Announcements'/)
    const shared = read('packages/shared/src/schemas/operations.ts')
    assert.match(shared, /'announcements'/)
    const staffPost = codeOf('apps/web/server/api/events/[id]/announcements.post.ts')
    assert.match(staffPost, /requireEventArea\(event, scope, id, 'announcements'/)
    assert.match(staffPost, /notifyTelegramPeople/)
    const panel = codeOf('apps/web/components/EventAnnouncementsPanel.vue')
    assert.match(panel, /Publish announcement/)
    assert.match(panel, /\/announcements/)
    const eventPage = codeOf('apps/web/pages/events/[id].vue')
    assert.match(eventPage, /EventAnnouncementsPanel/)
    assert.match(eventPage, /id: 'announcements'/)
  })
})
