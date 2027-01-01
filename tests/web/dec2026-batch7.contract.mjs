/**
 * AFC-1476 Dec 2026 batch 7 contract:
 * - one badge screen: /badge-creator redirects into /print-queue and the
 *   designer lives in the shared EventBadgeDesigner component
 * - kiosk "waiting to sync" truthfulness: queued print records replay and
 *   online check-ins do not leave phantom queued prints behind
 * - repeat check-in accommodation: old attended rows with no stored answer
 *   do not get roomed, kiosks never override, desk officers can explicitly
 * - outdoor/off-site check-in: return check refreshes after check-in and
 *   offline intents keep their session/accommodation answer
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('single badge designer and print queue screen', () => {
  it('badge-creator redirects into print-queue and no duplicate designer remains', () => {
    const old = read('apps/web/pages/events/[id]/badge-creator.vue')
    assert.match(old, /navigateTo\(`\/events\/\$\{id\}\/print-queue`/)
    assert.doesNotMatch(old, /Custom lines|addLine\(/)
    const queue = read('apps/web/pages/events/[id]/print-queue.vue')
    assert.match(queue, /EventBadgeDesigner/)
    assert.doesNotMatch(queue, /Badge layout — \{\{ badgeTemplate/)
    assert.doesNotMatch(queue, /label="Badge designer"/)
  })

  it('the shared designer holds the full layout editor and test print', () => {
    const cmp = read('apps/web/components/EventBadgeDesigner.vue')
    assert.match(cmp, /Custom lines — merge fields freely/)
    assert.match(cmp, /addLine\(\)/)
    assert.match(cmp, /template\.name_font_family/)
    assert.match(cmp, /template\.name_bold/)
    assert.match(cmp, /roomCode/)
    assert.match(cmp, /print-template/)
    assert.match(cmp, /testPrint|badgeUrl/)
  })

  it('navigation points at print-queue only and keeps one button', () => {
    const page = read('apps/web/pages/events/[id].vue')
    assert.match(page, /label="Badge designer & print queue"/)
    assert.match(page, /:to="`\/events\/\$\{id\}\/print-queue`"/)
    assert.doesNotMatch(page, /label="Badge print queue"/)
    assert.doesNotMatch(page, /\/events\/\$\{id\}\/badge-creator/)
    const badge = read('apps/web/pages/events/[id]/badge.vue')
    assert.match(badge, /\/print-queue`/)
    assert.doesNotMatch(badge, /\/badge-creator`/)
  })
})

describe('kiosk sync now clears queued prints and stays truthful', () => {
  const outbox = read('apps/web/composables/useKioskOutbox.ts')
  const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')

  it('replays queued print records after intents and marks them done', () => {
    assert.match(outbox, /export interface KioskReplayPrint/)
    assert.match(outbox, /postPrint\?: KioskReplayPrint/)
    assert.match(outbox, /printsSynced/)
    assert.match(outbox, /printsPending/)
    assert.match(outbox, /await postPrint\(job\)/)
    assert.match(outbox, /persist\(markPrintDone\(readStored\(\), job\.key\)\)/)
  })

  it('online check-in settles its local print marker instead of leaving a phantom', () => {
    assert.match(kiosk, /outbox\.markPrintRecordDone\(job\.key\)/)
    const onlineAt = kiosk.indexOf('outbox.markPrintRecordDone(job.key)')
    const queueAt = kiosk.indexOf('queuePrintAfterCheckIn({ ticketCode: ticket, name })')
    assert.ok(onlineAt > queueAt && queueAt > -1)
  })

  it('sync now posts queued prints through the badge print queue route', () => {
    assert.match(kiosk, /async function syncNow/)
    assert.match(kiosk, /sendBadgePrintJob\(printJob\.ticketCode, false\)/)
    assert.match(kiosk, /outcome\.printsPending/)
    assert.match(kiosk, /badge print/)
    assert.match(kiosk, /Still offline/)
  })

  it('offline intents keep registration, session and accommodation answers', () => {
    assert.match(outbox, /registration_id\?: string/)
    assert.match(outbox, /session_id\?: string/)
    assert.match(outbox, /accommodation_needed\?: boolean/)
    assert.match(kiosk, /session_id: query\.session_id/)
    assert.match(kiosk, /intent\.session_id \? \{ session_id: intent\.session_id \}/)
    assert.match(kiosk, /intent\.accommodation_needed/)
  })
})

describe('repeat check-in accommodation never re-asks or surprises', () => {
  const checkin = read('apps/web/server/api/events/[id]/check-in.post.ts')
  const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')
  const page = read('apps/web/pages/events/[id].vue')

  it('treats old attended rows with no stored answer as no accommodation', () => {
    assert.match(checkin, /alreadyAttended[\s\S]{0,80}storedAccommodation === true/)
    assert.match(
      checkin,
      /effectiveAccommodation = alreadyAttended[\s\S]{0,80}storedAccommodation === true/,
    )
  })

  it('kiosk never overrides after first check-in; desk officers explicitly can', () => {
    assert.match(checkin, /!device &&/)
    assert.match(checkin, /String\(body\.mode \?\? ''\) !== 'kiosk'/)
    assert.match(checkin, /body\.accommodation_override === true/)
    assert.doesNotMatch(kiosk, /accommodation_override/)
    assert.match(page, /checkinAccommodationOverride/)
    assert.match(page, /accommodation_override: true/)
    assert.match(page, /Update accommodation for an already checked-in person/)
  })

  it('kiosk hides the prompt for any already-checked-in person', () => {
    assert.match(
      kiosk,
      /v-if="!previewChecked \|\| \(!previewAlready && previewAccommodation === null\)"/,
    )
    assert.match(kiosk, /previewAlready && previewAccommodation === true/)
  })
})

describe('outdoor off-site check-in and return check refresh', () => {
  const page = read('apps/web/pages/events/[id].vue')
  const checkouts = read('apps/web/server/api/events/[id]/checkouts.get.ts')

  it('staff check-in sends the selected session and refreshes return check', () => {
    assert.match(
      page,
      /checkinSession\.value !== 'arrival' \? \{ session_id: checkinSession\.value \}/,
    )
    assert.match(page, /checkinRefreshTick/)
    assert.match(page, /watch\(\[checkinSession, checkinRefreshTick\]/)
    assert.match(page, /checkinRefreshTick\.value \+= 1/)
  })

  it('return check card renders for checkout sessions and lists not returned', () => {
    assert.match(page, /const checkinRequiresCheckout = computed/)
    assert.match(page, /<UCard v-if="checkinRequiresCheckout">/)
    assert.match(page, /returnCheck\.not_returned/)
    assert.match(page, /Mark returned/)
  })

  it('return check read uses attendance records for the selected session', () => {
    assert.match(checkouts, /attendance_records/)
    assert.match(checkouts, /sessionAttendanceKnown/)
    assert.match(checkouts, /not_returned/)
    assert.match(checkouts, /checked_out: checkedOut\.size/)
  })
})

describe('kiosk uses the portal design shell without confusing roster copy', () => {
  const layout = read('apps/web/layouts/kiosk.vue')
  const kiosk = read('apps/web/pages/events/[id]/kiosk.vue')

  it('shares the portal header, Nuxt UI pieces and wider container', () => {
    assert.match(layout, /Apostolic Faith Church Portal/)
    assert.match(layout, /i-lucide-church/)
    assert.match(layout, /<UBadge/)
    assert.match(layout, /max-w-3xl/)
  })

  it('removes bulk-roster wording and keeps plain-language footer', () => {
    assert.doesNotMatch(kiosk, /bulk roster/i)
    assert.doesNotMatch(layout, /bulk roster/i)
    assert.match(layout, /One person at a time/)
  })
})
