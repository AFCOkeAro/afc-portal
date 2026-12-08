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

describe('hub tabs replace the AFC-831 submenu (no nested children)', () => {
  const NAV = 'apps/web/utils/navigation.ts'
  const LAYOUT = 'apps/web/layouts/default.vue'

  it('no nested children remain: every hub is dashboard + tabs', () => {
    const src = codeOf(NAV)
    assert.doesNotMatch(src, /children: \[/, 'nav model carries no children')
    assert.match(src, /label: 'Reporting'/, 'Reporting stays the entry')
  })

  it('the attendance pages sit under the worship hub tabs', () => {
    for (const page of [
      'apps/web/pages/attendance/index.vue',
      'apps/web/pages/attendance/report.vue',
    ]) {
      assert.match(
        codeOf(page),
        /<SectionHubTabs group="worship" active="\/attendance\/report"/,
        `${page} highlights Reporting`,
      )
    }
  })

  it('the sidebar filters children by capability and renders them nested', () => {
    const src = codeOf(LAYOUT)
    assert.match(src, /item\.children/, 'sections carry filtered children')
    assert.match(src, /v-for="child in item\.children"/, 'nested list renders children')
  })

  it('the palette and section matcher follow children', () => {
    assert.match(
      codeOf('apps/web/components/CommandPalette.vue'),
      /flatMap/,
      'palette flattens children into go-to entries',
    )
    assert.match(
      codeOf(LAYOUT),
      /candidates\.push\(\{ to: child\.to/,
      'section matching follows child routes',
    )
  })
})
