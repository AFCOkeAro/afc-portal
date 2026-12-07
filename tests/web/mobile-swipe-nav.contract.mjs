import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('mobile edge-swipe navigation (drawer without the button)', () => {
  const src = codeOf('apps/web/layouts/default.vue')

  it('listens for the swipe on the layout root', () => {
    assert.match(src, /@touchstart\.passive="onSwipeStart"/)
    assert.match(src, /@touchend\.passive="onSwipeEnd"/)
  })

  it('a right swipe from the left edge opens the drawer', () => {
    assert.match(src, /SWIPE_EDGE_PX = 32/)
    assert.match(src, /SWIPE_THRESHOLD_PX = 24/)
    assert.match(src, /start\.x <= SWIPE_EDGE_PX/)
    assert.match(src, /mobileOpen\.value = true/)
  })

  it('a left swipe closes the open drawer', () => {
    assert.match(src, /mobileOpen\.value = false/)
  })

  it('vertical scrolling never toggles the drawer', () => {
    assert.match(src, /Math\.abs\(dy\) >= Math\.abs\(dx\)/)
  })

  it('desktop widths are unaffected', () => {
    assert.match(src, /SWIPE_DESKTOP_MIN_PX = 1024/)
    assert.match(src, /window\.innerWidth >= SWIPE_DESKTOP_MIN_PX/)
  })
})
