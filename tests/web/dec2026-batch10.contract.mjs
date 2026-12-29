/**
 * AFC-1476 Dec 2026 batch 10 contract:
 * - workers with an office but no appointment year are flagged in the person
 *   profile, people list and worker-claim review
 * - /print-queue collapses the badge designer by default
 * - outdoor-session repeat scan records the return from staffed desk and kiosk
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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

const { workerRoleLabelsWithoutYear } =
  await import('../../packages/shared/src/worker-roles.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('flag workers with no appointment year attached', () => {
  it('shared helper returns only bare role labels', () => {
    assert.deepEqual(
      workerRoleLabelsWithoutYear(['Teacher', 'Usher (2019)', 'AVS', 'Chorister (2014)']),
      ['Teacher', 'AVS'],
    )
    assert.deepEqual(workerRoleLabelsWithoutYear(['Teacher (2019)']), [])
    assert.deepEqual(workerRoleLabelsWithoutYear(null), [])
  })

  it('person profile shows a missing-year count and per-office warning badge', () => {
    const page = read('apps/web/pages/people/[id].vue')
    assert.match(page, /workerRoleLabelsWithoutYear/)
    assert.match(page, /workerRolesMissingYear/)
    assert.match(page, /\{\{ workerRolesMissingYear\.length \}\} missing year/)
    assert.match(page, /Year missing/)
  })

  it('people list flags each worker with a missing year beside their name', () => {
    const page = read('apps/web/pages/people/index.vue')
    assert.match(page, /workerRoleLabelsWithoutYear/)
    assert.match(page, /Worker year missing/)
    assert.match(page, /Missing appointment year:/)
  })

  it('worker claim review flags sheet roles without a year', () => {
    const page = read('apps/web/pages/workers/claims.vue')
    assert.match(page, /workerRoleLabelsWithoutYear/)
    assert.match(page, /Year missing:/)
  })
})

describe('print queue hides badge designer by default', () => {
  it('wraps EventBadgeDesigner in a closed CollapsibleCard', () => {
    const queue = read('apps/web/pages/events/[id]/print-queue.vue')
    assert.match(queue, /<CollapsibleCard :default-open="false">/)
    assert.match(queue, /Badge designer &amp; test print/)
    assert.match(queue, /Collapsed by default/)
    assert.match(queue, /<EventBadgeDesigner :event-id="id" \/>/)
  })
})

describe('staffed outdoor repeat scan records the return', () => {
  const checkin = read('apps/web/server/api/events/[id]/check-in.post.ts')
  const eventPage = read('apps/web/pages/events/[id].vue')
  const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')

  it('session reader carries requires_checkout and staff repeat scan returns', () => {
    assert.match(checkin, /requires_checkout: boolean/)
    assert.match(
      checkin,
      /fields: 'id,session_name,session_date,start_time,end_time,requires_checkout'/,
    )
    assert.match(
      checkin,
      /sessionRequiresCheckout = sessionRow\.requires_checkout === true/,
    )
    assert.match(checkin, /autoReturn/)
    assert.match(checkin, /input\.autoReturn && !checkoutAt && registrationId/)
    assert.match(checkin, /trigger: 'repeat_scan_return'/)
    assert.match(checkin, /returned: true,\s*\n?\s*returnedAt: occurredAt/)
    assert.match(checkin, /action: 'check_out'/)
  })

  it('kiosk repeat scan of an outdoor session also records the return', () => {
    assert.match(checkin, /autoReturn: sessionRequiresCheckout/)
    assert.match(checkin, /source: kioskMode \? 'kiosk' : 'staff'/)
    assert.match(kiosk, /sessionReturned/)
    assert.match(kiosk, /Welcome back — return recorded/)
  })

  it('event check-in messages distinguish return, already returned and session add', () => {
    assert.match(eventPage, /sessionInfo\?\.returned/)
    assert.match(eventPage, /Return recorded —/)
    assert.match(eventPage, /sessionInfo\?\.afterCheckout/)
    assert.match(eventPage, /Already returned from/)
    assert.match(eventPage, /no duplicate attendance recorded/)
    assert.match(eventPage, /added to /)
    assert.match(eventPage, /session\?: \{[\s\S]{0,400}returned\?: boolean/)
  })
})
