/**
 * AFC-1476 Dec 2026 batch 9 contract:
 * - repeat kiosk scan skips confirm and opens the session list; same-session
 *   rescan reports "you are already in this session"
 * - Return check works for checkout sessions with per-person actions, visible
 *   check-in/return timestamps and a rapid check-out/check-in time audit trail
 * - append-only attendance_session_events migration + rapid-movement helper
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { isRapidSessionMovement, RAPID_SESSION_WINDOW_MS } =
  await import('../../apps/web/server/utils/session-attendance-log.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('kiosk repeat scan goes straight to sessions and reports already in session', () => {
  const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')
  const checkin = read('apps/web/server/api/events/[id]/check-in.post.ts')

  it('skips the confirm tap when preview shows the person is already checked in', () => {
    assert.match(
      kiosk,
      /if \(preview\.already && pickableSessions\.value\.length > 0\) \{[\s\S]{0,500}stage\.value = 'session'[\s\S]{0,80}return/,
    )
    assert.match(
      kiosk,
      /if \(preview\.already && pickableSessions\.value\.length > 0\) \{[\s\S]{0,220}if \(lockedSession\.value\)/,
    )
    assert.match(kiosk, /You are already checked in — choose your session/)
  })

  it('shows an already-in-session message on a repeat session scan', () => {
    assert.match(kiosk, /Already in this session/)
    assert.match(kiosk, /You are already in[\s\S]{0,120}result\.sessionName/)
    assert.match(kiosk, /No duplicate[\s\S]{0,80}attendance was recorded/)
    assert.match(kiosk, /sessionAlready\?: boolean/)
    assert.match(kiosk, /sessionAlready: session\?\.already === true/)
  })

  it('server records the session idempotently and reports already=true', () => {
    assert.match(checkin, /already: true/)
    assert.match(checkin, /recordedAt: existingRow\.recorded_at/)
    assert.match(checkin, /recorded_at: recordedAt/)
    assert.match(
      checkin,
      /action: checkoutAt \? 'check_in_after_checkout' : 'check_in_duplicate'/,
    )
    assert.match(checkin, /action: checkoutAt \? 'check_in_after_checkout' : 'check_in'/)
    assert.match(checkin, /attendance_session_events|logSessionAttendanceEvent/)
  })
})

describe('return check timestamps and rapid check-out/check-in audit', () => {
  it('adds append-only session event log migration, rollback and DB suite', () => {
    const file =
      'services/directus/schema/migrations/20261220_0235_session_attendance_events.sql'
    assert.ok(existsSync(path.join(root, file)))
    const sql = read(file)
    assert.match(sql, /CREATE TABLE IF NOT EXISTS attendance_session_events/)
    for (const action of [
      'check_in',
      'check_in_duplicate',
      'check_out',
      'check_out_duplicate',
      'check_in_after_checkout',
    ]) {
      assert.match(sql, new RegExp(`'${action}'`))
    }
    assert.match(sql, /occurred_at\s+timestamptz NOT NULL DEFAULT now\(\)/)
    assert.match(sql, /GRANT SELECT, INSERT ON attendance_session_events TO directus_app/)
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/rollback/20261220_0235_session_attendance_events.down.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/179_session_attendance_events.sql')))
  })

  it('rapid movement helper flags pairs within two minutes and ignores far pairs', () => {
    assert.equal(RAPID_SESSION_WINDOW_MS, 120_000)
    const at = '2026-12-20T10:00:00.000Z'
    assert.equal(isRapidSessionMovement(at, '2026-12-20T10:00:30.000Z'), true)
    assert.equal(isRapidSessionMovement(at, '2026-12-20T10:02:00.000Z'), true)
    assert.equal(isRapidSessionMovement(at, '2026-12-20T10:02:01.000Z'), false)
    assert.equal(isRapidSessionMovement(at, null), false)
  })

  it('event log helper posts timestamp, actor, source and action', () => {
    const util = read('apps/web/server/utils/session-attendance-log.ts')
    assert.match(util, /RAPID_SESSION_WINDOW_MS = 2 \* 60 \* 1000/)
    assert.match(util, /isRapidSessionMovement/)
    assert.match(util, /\/items\/attendance_session_events/)
    assert.match(
      util,
      /occurred_at: input\.occurredAt \?\? new Date\(\)\.toISOString\(\)/,
    )
    assert.match(util, /recorded_by: input\.recordedBy \?\? null/)
    assert.match(util, /source: input\.source \?\? 'system'/)
  })

  it('checkout route stamps checked_out_at and logs the return action', () => {
    const route = read('apps/web/server/api/events/[id]/checkout.post.ts')
    assert.match(route, /checkedOutAt = new Date\(\)\.toISOString\(\)/)
    assert.match(route, /checked_out_at: checkedOutAt/)
    assert.match(route, /action: 'check_out'/)
    assert.match(route, /action: 'check_out_duplicate'/)
    assert.match(route, /logSessionAttendanceEvent/)
    assert.match(
      route,
      /already: true,\s*\n?\s*session_id: sessionId,\s*\n?\s*checked_out_at/,
    )
  })

  it('checkouts read returns timestamps, returned log, activity and suspicious flag', () => {
    const route = read('apps/web/server/api/events/[id]/checkouts.get.ts')
    assert.match(route, /checked_in_at/)
    assert.match(route, /session_checked_in_at/)
    assert.match(route, /checked_out_at/)
    assert.match(route, /activity_session_events|attendance_session_events/)
    assert.match(route, /isRapidSessionMovement/)
    assert.match(route, /rapid_movement: isRapidSessionMovement/)
    assert.match(route, /suspicious_count: suspiciousCount/)
    assert.match(route, /returned,/)
    assert.match(route, /activity,/)
    assert.match(route, /not_returned: notReturned/)
    assert.match(route, /sessionAttendanceKnown/)
    assert.match(route, /sessionPeople/)
  })

  it('return check UI shows times, per-person return, log and rapid warning', () => {
    const page = read('apps/web/pages/events/[id].vue')
    assert.match(page, /Return check &amp; time log/)
    assert.match(page, /function formatCheckTime/)
    assert.match(page, /function returnActionLabel/)
    assert.match(page, /@click="submitReturnCheck\(person\)"/)
    assert.match(page, /registration_id: person\.id/)
    assert.match(page, /returnCheckError && !returnCheck/)
    assert.match(page, /Session time log/)
    assert.match(page, /Rapid check-in\/out/)
    assert.match(page, /formatCheckTime\(entry\.checked_out_at\)/)
    assert.match(page, /formatCheckTime\(entry\.occurred_at\)/)
    assert.match(page, /checked_in_at: string \| null/)
    assert.match(page, /recorded_by: string \| null/)
  })
})
