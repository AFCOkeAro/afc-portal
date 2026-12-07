import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('kiosk trusted sessions endpoint (device-authed, publicity-independent)', () => {
  const src = codeOf('apps/web/server/api/events/[id]/kiosk-sessions.get.ts')

  it('is gated on the device credential or the staff registration grant', () => {
    assert.match(src, /x-afc-device-token/)
    assert.match(src, /resolveDeviceForEvent/)
    assert.match(src, /requireEventArea/)
    assert.match(src, /registration/)
    assert.match(src, /touchDevice/)
  })

  it('a closed tablet stays staff-only', () => {
    assert.match(src, /device\.open_access === false/)
    assert.match(src, /device_closed/)
  })

  it('returns only time/place/title fields, sorted', () => {
    assert.match(src, /KIOSK_SESSION_FIELDS/)
    assert.match(src, /session_name/)
    assert.match(src, /session_date/)
    assert.match(src, /start_time/)
    assert.match(src, /end_time/)
    assert.match(src, /venue/)
    assert.match(src, /sort.*session_date.*start_time.*session_name/)
    assert.match(src, /limit: -1/)
  })

  it('never emits headcount, attendance, or PII', () => {
    assert.doesNotMatch(src, /headcount_total/)
    assert.doesNotMatch(src, /registrant_/)
    assert.doesNotMatch(src, /email/)
    assert.doesNotMatch(src, /phone/)
  })

  it('reads through the admin token so a paired tablet works on private programmes', () => {
    assert.match(src, /directusAdminToken/)
  })

  it('returns the operator scope with a safe default', () => {
    assert.match(src, /kiosk_session_scope/)
    assert.match(src, /today_or_upcoming/)
  })
})

describe('kiosk session scope setting (per-event picker width)', () => {
  it('the migration adds the scope column with a guarded default', () => {
    const src = codeOf(
      'services/directus/schema/migrations/20261207_0137_event_kiosk_session_scope.sql',
    )
    assert.match(src, /kiosk_session_scope text NOT NULL DEFAULT 'today_or_upcoming'/)
    assert.match(src, /CHECK \(kiosk_session_scope IN \('today', 'today_or_upcoming', 'all_upcoming'\)\)/)
    assert.match(src, /GRANT SELECT \(kiosk_session_scope\), UPDATE \(kiosk_session_scope\)/)
  })

  it('the rollback drops the column and its check', () => {
    const src = codeOf(
      'services/directus/schema/migrations/rollback/20261207_0137_event_kiosk_session_scope.down.sql',
    )
    assert.match(src, /DROP CONSTRAINT IF EXISTS events_kiosk_session_scope_check/)
    assert.match(src, /DROP COLUMN IF EXISTS kiosk_session_scope/)
  })

  it('the scope route validates narrowly and requires the events update grant', () => {
    const src = codeOf('apps/web/server/api/events/[id]/kiosk-session-scope.patch.ts')
    assert.match(src, /z\.enum\(\['today', 'today_or_upcoming', 'all_upcoming'\]\)/)
    assert.match(src, /can\(scope, 'events', 'update'\)/)
    assert.match(src, /requireEventArea/)
    assert.match(src, /directusAdminToken/)
  })

  it('the event detail exposes the scope to staff', () => {
    assert.match(codeOf('apps/web/server/api/events/[id].get.ts'), /kiosk_session_scope/)
  })

  it('the Check-in tab offers the scope picker to event editors', () => {
    const src = codeOf('apps/web/pages/events/[id].vue')
    assert.match(src, /Kiosk sessions/)
    assert.match(src, /kioskScopeOptions/)
    assert.match(src, /kiosk-session-scope/)
    assert.match(src, /v-if="canEdit"/)
  })
})

describe('kiosk prefers the trusted feed when paired', () => {
  const src = codeOf('apps/web/pages/events/[id]/kiosk.vue')

  it('tries the device endpoint with the token before the public feed', () => {
    assert.match(src, /kiosk-sessions/)
    assert.match(src, /x-afc-device-token/)
    assert.match(src, /applyScheduleRows/)
    assert.match(src, /\/api\/public\/events\//)
  })

  it('applies the operator scope (today skips the fallback, all lists everything)', () => {
    assert.match(src, /kioskScope/)
    assert.match(src, /all_upcoming/)
    assert.match(src, /slice\(0, 100\)/)
  })

  it('never drops the public fallback', () => {
    assert.match(src, /Fall through to the public feed/)
  })
})
