import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(
  path.join(root, 'apps/web/components/EventAccommodationPanel.vue'),
  'utf8',
)
describe('batch 113 — rooms and unallocated side by side', () => {
  it('places Rooms and allocation and Unallocated registrations in one two-column row', () => {
    assert.match(src, /grid gap-4 lg:grid-cols-2 lg:items-start/)
    assert.match(src, /<div class="min-w-0 space-y-3">[\s\S]{0,400}Rooms and allocation/)
    assert.match(
      src,
      /<\/template>\s*<\/div>\s*<UCard class="min-w-0">[\s\S]{0,400}Unallocated registrations/,
    )
  })
})
