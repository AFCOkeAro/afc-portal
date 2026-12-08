import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('hub cleanup: single menu, in-tab workflows, one dashboard', () => {
  it('the sidebar carries no nested children', () => {
    const src = codeOf('apps/web/utils/navigation.ts')
    assert.doesNotMatch(src, /children: \[/)
  })

  it('no duplicate Dashboard menu item (header + tabs cover it)', () => {
    const src = codeOf('apps/web/utils/navigation.ts')
    assert.doesNotMatch(src, /label: 'Dashboard',\s*\n\s*to: '\/dashboard'/)
    assert.match(src, /to: '\/dashboard',/)
  })

  it('workflows has one route per hub, each in-tab', () => {
    assert.ok(!existsSync(path.join(root, 'apps/web/pages/workflows/index.vue')))
    assert.ok(existsSync(path.join(root, 'apps/web/pages/workflows.vue')))
    assert.ok(existsSync(path.join(root, 'apps/web/pages/communications/chains.vue')))
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Workflows',[\s\S]*?to: '\/workflows'/)
    assert.match(nav, /label: 'Workflows',[\s\S]*?to: '\/communications\/chains'/)
    assert.match(
      codeOf('apps/web/pages/workflows.vue'),
      /<SectionHubTabs group="office" active="\/workflows"/,
    )
    assert.match(
      codeOf('apps/web/pages/communications/chains.vue'),
      /<SectionHubTabs group="communications" active="\/communications\/chains"/,
    )
  })

  it('the workflow tasks tab reads the same church-office tasks', () => {
    assert.match(
      codeOf('apps/web/pages/workflows.vue'),
      /api\.get<[\s\S]*?>\('\/api\/tasks'\)/,
    )
    assert.match(
      codeOf('apps/web/pages/tasks/index.vue'),
      /api\.get<[\s\S]*?>\('\/api\/tasks'/,
    )
  })
})

describe('hub cleanup: honest maps', () => {
  it('the map API emits areas (HQ-placed) and conference centres', () => {
    const src = codeOf('apps/web/server/api/map/index.get.ts')
    assert.match(src, /conference_centres/)
    assert.match(src, /headquarters_type/)
    assert.match(src, /kind: 'area'/)
    assert.match(src, /kind: 'conference_centre'/)
    assert.match(src, /never invented/)
  })

  it('ChurchMap plots areas and centres and never plots (0, 0)', () => {
    const src = codeOf('apps/web/components/ChurchMap.vue')
    assert.match(src, /conference_centres/)
    assert.match(src, /'areas'/)
    assert.match(src, /pin\.lat === 0 && pin\.lng === 0/)
  })

  it('the map page draws spine links only', () => {
    const src = codeOf('apps/web/pages/map.vue')
    assert.match(src, /conference_centre/)
    assert.match(src, /SPINE_KINDS/)
    assert.match(src, /households and people never draw lines/)
    assert.match(src, /hasCoords/)
  })

  it('people pins skip ocean coordinates', () => {
    assert.match(
      codeOf('apps/web/pages/people/dashboard.vue'),
      /Number\(row\.lat\) === 0 && Number\(row\.lng\) === 0/,
    )
  })
})
