/**
 * AFC-1476 Dec 2026 batch 47 contract:
 * - Legacy/already-checked-in registrations whose accommodation_needed is
 *   still null can be asked once on a Telegram rescan; the explicit answer
 *   fills the blank without overriding an existing true/false choice.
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

describe('Telegram scanner fills missing accommodation on legacy checked-in scans', () => {
  it('prompts even for already-checked-in rows when accommodation is unknown', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    const block = page.slice(
      page.indexOf('if (selectedEvent?.is_residential'),
      page.indexOf('const res = await postScan'),
    )
    assert.match(block, /preview\.accommodation_needed === null/)
    assert.doesNotMatch(block, /!preview\.already/)
  })

  it('records a missing answer once without overriding a stored answer', () => {
    const post = codeOf('apps/web/server/api/telegram/mini/badge-scanner.post.ts')
    assert.match(post, /let storedAccommodation =/)
    assert.match(post, /let effectiveAccommodation =/)
    assert.match(
      post,
      /if \(storedAccommodation === null && providedAccommodation !== null\)/,
    )
    assert.match(post, /body: \{ accommodation_needed: providedAccommodation \}/)
    assert.match(post, /accommodation_needed: effectiveAccommodation/)
  })
})
