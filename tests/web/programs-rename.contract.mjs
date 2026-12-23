/**
 * AFC-845 / restructure contract — Events section label.
 *
 * The nav group label is Events; the key and routes stay `events` (no URL
 * churn, no grant changes). Page headings already use the programme wording.
 *
 * Run: node --test tests/web/programs-rename.contract.mjs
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
    .replace(/\/\/.*/g, '')

const NAV = 'apps/web/utils/navigation.ts'

describe('AFC-845 / restructure events label', () => {
  it('the nav group reads Events on the stable events key', () => {
    const src = codeOf(NAV)
    assert.match(src, /key: 'events',[\s\S]{0,80}?label: 'Events'/)
    assert.match(src, /to: '\/events'/)
  })
})
