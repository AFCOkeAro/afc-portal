/**
 * AFC-1476 Dec 2026 batch 48 contract:
 * - Residential check-in with accommodation needed auto-allocates the first
 *   active eligible room with a free bed (staff/kiosk check-in + Telegram
 *   scanner), preserving manual allocations and failing soft when full.
 * - Accommodation admins can move a selected subset of a room's occupants to
 *   another room in one action, with eligibility and capacity checks.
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

describe('Automatic room allocation and selected occupant moves', () => {
  it('auto-allocates the first active eligible room with capacity', () => {
    const helper = codeOf('apps/web/server/utils/accommodation.ts')
    assert.match(helper, /export async function autoAllocateRoomForRegistration/)
    assert.match(helper, /eventRow\.is_residential !== true/)
    assert.match(helper, /reason: 'not_residential'/)
    assert.match(helper, /reason: 'already_allocated'/)
    assert.match(helper, /sort_order,name/)
    assert.match(helper, /status: \{ _eq: 'active' \}/)
    assert.match(helper, /\(counts\.get\(roomId\) \?\? 0\) >= capacity/)
    assert.match(helper, /eligibilityIssuesForRoom\(room, person, referenceDate\)/)
    assert.match(helper, /notes: 'Auto-allocated at check-in'/)
    assert.match(helper, /method: 'POST'/)
    assert.match(helper, /reason: 'no_eligible_room'/)
  })

  it('check-in auto-allocates after the first or legacy accommodation check-in', () => {
    const checkin = codeOf('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(checkin, /autoAllocateRoomForRegistration,\s*\n\s*roomForRegistration/)
    assert.match(checkin, /autoAllocated = auto\.allocated/)
    assert.match(checkin, /auto_allocated: autoAllocated/)
    assert.match(
      checkin,
      /if \(alreadyAttended\) \{[\s\S]*?autoAllocateRoomForRegistration/,
    )
    assert.match(
      checkin,
      /if \(effectiveAccommodation === true\) \{[\s\S]*?autoAllocateRoomForRegistration/,
    )
  })

  it('Telegram scanner auto-allocates before queuing the badge print', () => {
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(post, /autoAllocateRoomForRegistration,\s*\n\s*roomForRegistration/)
    assert.match(post, /const auto = await autoAllocateRoomForRegistration/)
    assert.match(post, /auto_allocated: autoAllocated/)
    const attendedAuto = post.indexOf('let autoAllocated = false')
    const attendedQueue = post.indexOf('const badgePrint = await queueTelegramBadgePrint')
    assert.ok(attendedAuto >= 0 && attendedQueue > attendedAuto)
    const newAuto = post.lastIndexOf('let autoAllocated = false')
    const newQueue = post.lastIndexOf('const badgePrint = await queueTelegramBadgePrint')
    assert.ok(newAuto > attendedAuto && newQueue > newAuto)
  })

  it('moves a selected subset of occupants with eligibility and capacity checks', () => {
    const route = codeOf(
      'apps/web/server/api/events/[id]/rooms/[roomId]/move-selected.post.ts',
    )
    assert.match(route, /allocation_ids/)
    assert.match(route, /no_people_selected/)
    assert.match(route, /allocation_not_in_room/)
    assert.match(
      route,
      /filter:\s*\{[\s\S]*?room: \{ _eq: roomId \}[\s\S]*?id: \{ _in: allocationIds \}/,
    )
    assert.match(route, /eligibilityIssuesForRoom\(target\.data, person, referenceDate\)/)
    assert.match(route, /capacity - \(targetAllocations\.data \?\? \[\]\)\.length/)
    assert.match(route, /method: 'PATCH'/)
    assert.match(route, /body: \{ room: targetRoomId \}/)
    assert.match(route, /moved: moving\.length/)
  })

  it('shows a move-selected workflow on the accommodation panel', () => {
    const panel = codeOf('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /label="Move selected"/)
    assert.match(panel, /openMoveSelected\(room\)/)
    assert.match(panel, /moveSelectedOpen/)
    assert.match(panel, /moveSelectedIds/)
    assert.match(panel, /toggleMoveSelected/)
    assert.match(panel, /\/move-selected/)
    assert.match(panel, /allocation_ids: moveSelectedIds\.value/)
    assert.match(panel, /Move selected \(/)
  })

  it('scanner UI reports auto-allocated rooms and manual-allocation fallback', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /auto_allocated\?: boolean/)
    assert.match(page, /scannerResult\.auto_allocated/)
    assert.match(page, /No matching room with a free bed/)
  })
})
