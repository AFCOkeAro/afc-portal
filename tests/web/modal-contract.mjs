/**
 * Modal interaction contract.
 *
 * Every UModal in the app must be non-dismissible by outside click/Escape;
 * operators close it with the explicit close button. The template editor also
 * uses a wide modal and a sandboxed, full-height email preview iframe.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

describe('all modals are explicit-close only', () => {
  it('every UModal carries :dismissible="false"', () => {
    const files = walk(path.join(root, 'apps/web')).filter(
      (file) => file.endsWith('.vue') && !file.includes('/.nuxt/'),
    )
    const missing = []
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      if (!text.includes('<UModal')) continue
      const tags = text.match(/<UModal\b[^>]*>/g) ?? []
      for (const tag of tags) {
        if (!tag.includes(':dismissible="false"')) missing.push(file)
      }
    }
    assert.deepEqual(missing, [], `modals missing :dismissible="false": ${missing.join(', ')}`)
  })
})

describe('template editor modal is usable', () => {
  const page = readFileSync(
    path.join(root, 'apps/web/pages/communications/templates.vue'),
    'utf8',
  )

  it('uses a wide editor and a large sandboxed preview', () => {
    assert.match(page, /max-w-6xl/)
    assert.match(page, /h-\[34rem\]/)
    assert.match(page, /sandbox=""/)
    assert.match(page, /Compile preview/)
  })
})
