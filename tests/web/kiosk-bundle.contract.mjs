import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('kiosk ticket-QR scan tab', () => {
  const src = codeOf('apps/web/pages/events/[id]/kiosk.vue')

  it('offers scan alongside ticket code and name', () => {
    assert.match(src, /type Tab = 'ticket' \| 'name' \| 'scan'/)
    assert.match(src, /Scan ticket QR/)
    assert.match(src, /kiosk__video/)
  })

  it('decodes a code, URL or check-in link into the ticket flow', () => {
    assert.match(src, /extractTicketCode/)
    assert.match(src, /ticketInput\.value = code/)
    assert.match(src, /goConfirm\(\)/)
  })

  it('a denied camera degrades to typing, and the stream stops on leave', () => {
    assert.match(src, /Type the ticket code instead/)
    assert.match(src, /stopTicketScan/)
    assert.match(src, /watch\(tab/)
  })
})

describe('kiosk name disambiguation with masked contacts', () => {
  const src = codeOf('apps/web/server/api/events/[id]/kiosk-candidates.post.ts')

  it('is gated on the device credential or the staff registration grant', () => {
    assert.match(src, /x-afc-device-token/)
    assert.match(src, /requireEventArea/)
  })

  it('returns at most five matches with masked contacts only', () => {
    assert.match(src, /MAX_CANDIDATES = 5/)
    assert.match(src, /email_masked/)
    assert.match(src, /phone_masked/)
    assert.match(src, /slice\(0, MAX_CANDIDATES\)/)
  })

  it('never emits a raw email or phone number', () => {
    assert.doesNotMatch(src, /contact_value/)
    assert.match(src, /\*\*\*/)
  })

  it('the check-in route accepts the picked registration id within the event', () => {
    const checkin = codeOf('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(checkin, /registration_id/)
    assert.match(checkin, /filter: \{ event: \{ _eq: id \} \}/)
  })

  it('the kiosk picks by id and auto-populates the visible name', () => {
    const page = codeOf('apps/web/pages/events/[id]/kiosk.vue')
    assert.match(page, /pickCandidate/)
    assert.match(page, /registration_id: candidate\.id/)
    assert.match(page, /nameInput\.value = candidate\.name/)
    assert.match(page, /kiosk__pick/)
  })
})

describe('portal device list notices pairing without reload', () => {
  const src = codeOf('apps/web/pages/events/[id].vue')

  it('polls while the Check-in tab is open and pending devices exist', () => {
    assert.match(src, /devicePoller/)
    assert.match(src, /setInterval/)
    assert.match(src, /stopDevicePolling/)
    assert.match(src, /status === 'pending'/)
  })

  it('announces a pending-to-active transition by name', () => {
    assert.match(src, /just paired/)
    assert.match(src, /before\.get\(row\.id\) === 'pending'/)
  })
})

describe('kiosk session pick: every self check-in lands on a session', () => {
  const src = codeOf('apps/web/pages/events/[id]/kiosk.vue')

  it('loads today’s sessions from the public feed', () => {
    assert.match(src, /sessionsToday/)
    assert.match(src, /\/api\/public\/events\/\$\{id\}/)
    assert.match(src, /session_date/)
  })

  it('always offers the pick after identity confirm when sessions run today', () => {
    assert.match(src, /proceedFromConfirm/)
    assert.match(src, /stage\.value = .session./)
    assert.match(src, /pickSession/)
    assert.match(src, /session_id: session\.id/)
  })

  it('shows the assigned session on the success screen', () => {
    assert.match(src, /sessionName/)
    assert.match(src, /Session <strong>/)
  })

  it('falls back to upcoming sessions when none run today', () => {
    assert.match(src, /upcomingSessions/)
    assert.match(src, /sessionsLookahead/)
    assert.match(src, /Nothing runs today/)
    assert.match(src, /pickableSessions/)
  })

  it('the server scopes the session to the event and records idempotently', () => {
    const route = codeOf('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(route, /session_id/)
    assert.match(route, /session_refused/)
    assert.match(route, /recordSessionAttendance/)
    assert.match(route, /attendance_records/)
  })
})
