import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function codeOf(rel) {
  return readFileSync(path.join(root, rel), 'utf8')
}

describe('merged communications surface', () => {
  it('one nav entry: Communications', () => {
    const src = codeOf('apps/web/utils/navigation.ts')
    assert.match(src, /label: 'Communications',/)
    assert.match(src, /to: '\/communications\/history'/)
    assert.doesNotMatch(src, /label: 'Delivery log'/)
    assert.doesNotMatch(src, /label: 'History',/)
  })

  it('old route redirects to the Messages tab', () => {
    assert.match(
      codeOf('apps/web/pages/communications/index.vue'),
      /navigateTo\('\/communications\/history\?view=messages'/,
    )
  })

  it('history page tabs Messages and Deliveries with deep links', () => {
    const src = codeOf('apps/web/pages/communications/history.vue')
    assert.match(src, /label="Messages"/)
    assert.match(src, /label="Deliveries"/)
    assert.match(src, /view === 'messages'|view=messages/)
    assert.match(src, /DeliveryLogPanel v-if/)
  })

  it('DeliveryLogPanel is a panel, not a page', () => {
    const src = codeOf('apps/web/components/DeliveryLogPanel.vue')
    assert.doesNotMatch(src, /definePageMeta/)
    assert.doesNotMatch(src, /<PageHeader/)
    assert.match(src, /recipient_counts/)
  })
})

describe('hierarchy labels and branch pins', () => {
  it('zone and area read their canonical names on the map', () => {
    const src = codeOf('apps/web/server/api/map/index.get.ts')
    assert.match(src, /endsWith\(' Zone'\)/)
    assert.match(src, /endsWith\(' Area'\)/)
  })

  it('branch pins read Branch · Zone · Area with zone/area popups', () => {
    const src = codeOf('apps/web/pages/map.vue')
    assert.match(src, /function pinName/)
    assert.match(src, /zoneAreaAddress/)
    assert.match(src, /Zone · Area|Zone \\u00b7 Area|' · '|join\(' · '\)/)
  })
})

describe('minutes creator self-read + probe filter', () => {
  it('detail falls back to creator self-read', () => {
    const src = codeOf('apps/web/server/api/minutes/[id].get.ts')
    assert.match(src, /minutes\.creator_self_read/)
    assert.match(src, /created_by/)
  })

  it('list strips fixture rows', () => {
    assert.match(
      codeOf('apps/web/server/api/minutes/index.get.ts'),
      /probe|TEST|seed|sample/i,
    )
  })
})

describe('office dashboard follows rows', () => {
  it('four-count row is 2-col mobile / 4-col desktop', () => {
    assert.match(
      codeOf('apps/web/pages/office/dashboard.vue'),
      /class="grid grid-cols-2 gap-3 xl:grid-cols-4"/,
    )
  })

  it('each subject gets its own pipeline row with a working CTA', () => {
    const src = codeOf('apps/web/pages/office/dashboard.vue')
    for (const heading of [
      'Minutes pipeline',
      'Tasks pipeline',
      'Transfers path',
      'Departments path',
    ]) {
      assert.match(src, new RegExp(heading))
    }
    assert.match(src, /to="\/minutes\/new"/)
    assert.match(src, /to="\/transfers"/)
    assert.match(src, /to="\/departments"/)
  })
})

describe('rich editor: undo/redo, single rich mode', () => {
  it('history stacks with undo/redo', () => {
    const src = codeOf('apps/web/components/MinutesBodyEditor.vue')
    assert.match(src, /function undo/)
    assert.match(src, /function redo/)
    assert.match(src, /past\.value/)
    assert.match(src, /future\.value/)
  })

  it('single rich surface, markdown saved', () => {
    const src = codeOf('apps/web/components/MinutesBodyEditor.vue')
    assert.match(src, /contenteditable="true"/)
    assert.match(src, /richToMarkdown/)
    assert.match(src, /Show saved markdown/)
    assert.doesNotMatch(src, /MODES/)
    assert.doesNotMatch(src, /mode === 'preview'/)
  })

  it('saves as markdown with inline emphasis round-tripped', () => {
    const src = codeOf('apps/web/components/MinutesBodyEditor.vue')
    assert.match(src, /withInline/)
    assert.match(src, /\*\*.*\*\*/)
  })
})

describe('time-off rework: shared table, searchable, decision-visible', () => {
  it('requests and approvals share columns incl. requester search', () => {
    const src = codeOf('apps/web/pages/time-off.vue')
    assert.match(src, /requestSearch/)
    assert.match(src, /filteredRequests/)
    assert.match(src, /filteredApprovals/)
  })

  it('layout widens: filters in one row', () => {
    assert.match(
      codeOf('apps/web/pages/time-off.vue'),
      /lg:grid-cols-\[220px_220px_1fr_auto\]/,
    )
  })
})
