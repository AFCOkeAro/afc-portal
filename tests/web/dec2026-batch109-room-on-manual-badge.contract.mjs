import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 109 — manual/printed badge jobs always include the allocated room', () => {
  it('room lookup ignores cancelled allocations and returns the newest active room', () => {
    const src = read('apps/web/server/utils/accommodation.ts')
    assert.match(src, /sort: '-allocated_at'/)
    assert.match(src, /activeAllocation = \(allocation\.data \?\? \[\]\)\.find/)
    assert.match(src, /String\(row\.status \?\? 'allocated'\) !== 'cancelled'/)
  })

  it('print jobs create/reprint with the room and refresh queued duplicate jobs', () => {
    const src = read('apps/web/server/api/events/[id]/print-jobs/index.post.ts')
    assert.match(
      src,
      /const room = await roomForRegistration\(event, String\(reg\.id\)\)\s*\n\s*const refreshQueuedRoom/,
    )
    assert.match(src, /room_name: nextName,\s*\n\s*room_code: nextCode/)
    assert.match(
      src,
      /return \{ data: await refreshQueuedRoom\(existing\), meta: \{ duplicate: true \} \}/,
    )
    assert.match(
      src,
      /room_code: room\?\.room_code \?\? null,\s*\n\s*room_name: room\?\.name \?\? null/,
    )
  })

  it('print agent resolves allocated rooms even when accommodation_needed is not set', () => {
    const src = read('apps/web/server/api/events/[id]/print-agent/next.get.ts')
    assert.match(src, /registration: \{ _in: registrationIds \}/)
    assert.doesNotMatch(src, /const roomNeededIds =/)
    assert.match(
      src,
      /const allocation = allocationByRegistration\.get\(registrationId\)/,
    )
    assert.match(src, /room_name: room\.name\.trim\(\) \|\| null/)
  })
})
