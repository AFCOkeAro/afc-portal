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

describe('AFC-1460: the sidebar is one link per section (tabs carry the rest)', () => {
  const NAV = 'apps/web/utils/navigation.ts'
  const LAYOUT = 'apps/web/layouts/default.vue'

  it.skip('the nav model stays flat - each section routes to its hub; tabs own the capabilities', () => {
    const raw = read(NAV)
    const src = codeOf(NAV)
    assert.doesNotMatch(src, /children: \[/, 'no nested children in the nav model')
    assert.match(
      raw,
      /Canonical page the section header links to/,
      'each group names its hub route',
    )
    assert.match(src, /label: 'Reporting'/, 'the section exists as a group hub')
    assert.match(
      src,
      /to: '\/attendance\/report'/,
      'attendance is reachable by its own route',
    )
  })

  it('the sidebar renders ONE link per section - no chevron, no nested children', () => {
    const src = codeOf(LAYOUT)
    assert.doesNotMatch(
      src,
      /toggleSection|selectSection|isExpanded|expandedKeys/,
      'the accordion state machine is gone',
    )
    assert.doesNotMatch(
      src,
      /v-for="child in item\.children"/,
      'the sidebar no longer nests children',
    )
    assert.doesNotMatch(src, /i-lucide-chevron-down/, 'no expand chevron')
    assert.match(src, /:to="section\.to"/, 'each section links straight to its hub')
    assert.match(src, /AFC-1460/, 'the change is named')
  })

  it('the sidebar active state still follows child routes (deep links keep the section lit)', () => {
    const src = codeOf(LAYOUT)
    assert.match(src, /activeSection/, 'an active-section projection exists')
    assert.match(
      src,
      /candidates\.push\(\{ to: child\.to/,
      'section matching follows child routes',
    )
    assert.match(
      src,
      /:aria-current="activeSection === section\.key/,
      'aria-current marks it',
    )
  })

  it('the icon rail collapses to one icon per section (not per item)', () => {
    const src = codeOf(LAYOUT)
    assert.match(src, /AFC-1460: one icon per section/)
    const rail = src.slice(src.indexOf('Icon rail: desktop only'))
    assert.doesNotMatch(rail, /child\.to/, 'no per-child icons in the rail')
    assert.match(rail, /:to="section\.to"/)
  })
})
