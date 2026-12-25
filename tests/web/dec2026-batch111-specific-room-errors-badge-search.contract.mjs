import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 111 — specific room-allocation errors and recent badge search', () => {
  it('returns a specific auto-allocation failure message', () => {
    const src = read('apps/web/server/utils/accommodation.ts')
    assert.match(src, /message\?: string \| null/)
    assert.match(src, /Gender not recorded on the participant profile/)
    assert.match(src, /All matching rooms are full/)
    assert.match(src, /No active room matches this participant/)
  })

  it('surfaces the room failure message in check-in, Telegram scanner and event UI', () => {
    const checkin = read('apps/web/server/api/events/[id]/check-in.post.ts')
    assert.match(checkin, /room_allocation_message: roomAllocationMessage/)
    const scanner = read('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(scanner, /room_allocation_message: roomAllocationMessage/)
    const telegram = read('apps/web/pages/telegram/app.vue')
    assert.match(telegram, /scannerResult\.room_allocation_message/)
    const eventPage = read('apps/web/pages/events/[id].vue')
    assert.match(eventPage, /result\.meta\.room_allocation_message/)
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /function roomAssignReason/)
    assert.match(panel, /Gender not recorded — set gender to Male or Female/)
    assert.match(panel, /{{ roomAssignReason\(person\) }}/)
  })

  it('adds search to the recent badge jobs list', () => {
    const src = read('apps/web/pages/events/[id]/print-queue.vue')
    assert.match(src, /const jobSearch = ref\(''\)/)
    assert.match(src, /const filteredJobs = computed/)
    assert.match(src, /v-for="job in filteredJobs"/)
    assert.match(src, /Search badge jobs/)
    assert.match(src, /No badge jobs match/)
  })
})
