/**
 * AFC-1476 Dec 2026 batch 30 contract:
 * - Participants who needed a room at check-in have badge printing held until
 *   a room is allocated and a 5-second settle window has passed; the claimed
 *   job then carries the current room name/code.
 * - Participants who did not need a room at check-in print immediately, and
 *   held jobs are skipped rather than blocking the queue.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  BADGE_ROOM_ALLOCATION_DELAY_MS,
  badgeRoomPrintReadyAt,
  isBadgeRoomPrintReady,
} from '../../apps/web/server/utils/badge-print-delay.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('room-needed badges wait for room allocation', () => {
  it('uses a 5-second settle window after the room allocation timestamp', () => {
    assert.equal(BADGE_ROOM_ALLOCATION_DELAY_MS, 5000)
    const allocatedAt = '2026-12-21T12:00:00.000Z'
    const allocatedMs = Date.parse(allocatedAt)
    assert.equal(badgeRoomPrintReadyAt(allocatedAt), allocatedMs + 5000)
    assert.equal(isBadgeRoomPrintReady(allocatedAt, allocatedMs + 4999), false)
    assert.equal(isBadgeRoomPrintReady(allocatedAt, allocatedMs + 5000), true)
    assert.equal(isBadgeRoomPrintReady(null, Date.now()), false)
    assert.equal(isBadgeRoomPrintReady('not-a-date', Date.now()), false)
  })

  it('print-agent next holds room-needed jobs and lets day attendees print immediately', () => {
    const route = read('apps/web/server/api/events/[id]/print-agent/next.get.ts')
    assert.match(route, /accommodation_needed/)
    assert.match(route, /event_room_allocations/)
    assert.match(route, /allocated_at/)
    assert.match(route, /isBadgeRoomPrintReady\(allocation\.allocated_at, nowMs\)/)
    assert.match(
      route,
      /if \(needsRoom\) continue[\s\S]{0,80}chosen = \{ job, room: null \}[\s\S]{0,20}break/,
    )
    assert.match(route, /if \(allocation\?\.room\) \{/)
    assert.match(route, /const room = roomById\.get\(allocation\.room\)/)
    assert.match(
      route,
      /if \(!isBadgeRoomPrintReady\(allocation\.allocated_at, nowMs\)\) continue/,
    )
    assert.match(route, /room_code: chosen\.room\.room_code/)
    assert.match(route, /room_name: chosen\.room\.room_name/)
    assert.match(route, /limit: 200/)
  })
})
