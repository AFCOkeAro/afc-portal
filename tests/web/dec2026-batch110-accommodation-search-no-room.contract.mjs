import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('batch 110 — accommodation search and no-room-needed badge release', () => {
  it('adds a general participant/room search at the top of the accommodation panel', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /Find participant \/ room/)
    assert.match(panel, /participantSearchResults/)
    assert.match(panel, /Search participant room allocation/)
    assert.match(panel, /roomLabel/)
    assert.match(panel, /Unallocated/)
  })

  it('adds a search box to the unallocated registrations list', () => {
    const panel = read('apps/web/components/EventAccommodationPanel.vue')
    assert.match(panel, /const unallocatedSearch = ref\(''\)/)
    assert.match(panel, /const filteredUnallocated = computed/)
    assert.match(panel, /v-for="person in filteredUnallocated"/)
    assert.match(panel, /Search unallocated participants/)
  })

  it('lets staff mark an already checked-in attendee as not needing a room', () => {
    const page = read('apps/web/pages/events/[id].vue')
    assert.match(page, /label: 'No room needed'/)
    assert.match(page, /async function clearAccommodationNeeded/)
    assert.match(page, /accommodation_needed: false,\s*\n\s*accommodation_override: true/)
    assert.match(page, /queued badge print can now go through/)
    const api = read('apps/web/server/api/events/[id].get.ts')
    assert.match(api, /'accommodation_needed'/)
    const types = read('apps/web/types/portal.ts')
    assert.match(types, /accommodation_needed\?: boolean \| null/)
  })
})
