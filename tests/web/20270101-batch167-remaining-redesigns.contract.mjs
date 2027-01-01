/**
 * Batch 167 contract — remaining UI/UX redesign and accessibility backlog.
 *
 * Run: node --test tests/web/20270101-batch167-remaining-redesigns.contract.mjs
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

describe('batch 167 — dashboard, people, office and communications', () => {
  it('adds a My work queue for assigned tasks and visitor follow-ups', () => {
    const page = codeOf('apps/web/pages/dashboard.vue')
    assert.match(page, /BLOCK_KEYS = \[\s*\n\s*'my-work'/)
    assert.match(page, /'my-work': 'My work'/)
    assert.match(page, /id="my-work"/)
    assert.match(page, /dashboard-my-work/)
    assert.match(page, /Assigned tasks and visitor follow-ups waiting on you/)
    assert.match(page, /status: 'todo,in_progress,blocked'/)
    assert.match(page, /to="\/visitors\?status=follow_up"/)
  })

  it('makes the person form progressive-disclosure with save & add another', () => {
    const modal = read('apps/web/components/PeopleFormModal.vue')
    assert.match(modal, /Employment &amp; education \(optional\)/)
    assert.match(modal, /Address details \(optional\)/)
    assert.match(modal, /Spiritual history \(optional\)/)
    assert.match(modal, /hasEmploymentEducation/)
    assert.match(modal, /hasAddressDetails/)
    assert.match(modal, /hasSpiritualHistory/)
    assert.match(modal, /Save & add another/)
    assert.match(modal, /async function submit\(keepOpen = false\)/)
    assert.match(modal, /function clearForNextPerson/)
  })

  it('adds direct register links on Office Management', () => {
    const page = codeOf('apps/web/pages/office/management.vue')
    assert.match(page, /aria-label="Open registers directly"/)
    assert.match(page, /:key="`direct-\$\{entry\.id\}`"/)
    assert.match(page, /:to="entry\.to"/)
  })

  it('saves communications drafts locally with clickable steps and send handoff', () => {
    const page = codeOf('apps/web/pages/communications/new.vue')
    assert.match(page, /DRAFT_KEY = 'afc:communications:new-draft:v1'/)
    assert.match(page, /function saveLocalDraft/)
    assert.match(page, /function restoreLocalDraft/)
    assert.match(page, /function goToStep/)
    assert.match(page, /function copyDraftPreview/)
    assert.match(page, /Draft auto-saved in this browser/)
    assert.match(page, /Open event messages/)
    assert.match(page, /Open workflows/)
    assert.match(page, /role="status"/)
  })
})

describe('batch 167 — data quality, accessibility and department scope', () => {
  it('paginates data-quality tables, links summary jumps and the coordinate tool', () => {
    const table = codeOf('apps/web/components/DataQualityTable.vue')
    assert.match(table, /const pageSize = 50/)
    assert.match(table, /const paged = computed/)
    assert.match(table, /:id="tableKey"/)
    assert.match(table, /label="Previous"/)
    assert.match(table, /label="Next"/)
    const page = codeOf('apps/web/pages/admin/data-quality.vue')
    assert.match(page, /Jump to missing coordinates/)
    assert.match(page, /Open coordinate tool/)
    assert.match(page, /to="\/churches#coordinate-completion"/)
    assert.match(
      codeOf('apps/web/pages/churches/index.vue'),
      /id="coordinate-completion"/,
    )
  })

  it('labels key filter controls and improves mobile touch/contrast CSS', () => {
    const welfare = codeOf('apps/web/components/WelfareReportsPanel.vue')
    assert.match(welfare, /aria-label="Filter by status"/)
    assert.match(welfare, /aria-label="Filter by category"/)
    assert.match(welfare, /aria-label="Filter by priority"/)
    const css = read('apps/web/assets/css/main.css')
    assert.match(css, /html:not\(\.dark\) \.text-gray-400/)
    assert.match(css, /@media \(max-width: 640px\)/)
    assert.match(css, /min-height: 44px/)
  })

  it('scopes staff department-leader people reads and edits to assigned departments', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /export async function departmentLeaderPersonIds/)
    assert.match(portal, /export function personIdFilter/)
    assert.match(portal, /scope\.roles\.includes\('department_leader'\)/)
    assert.match(portal, /people_departments/)
    const list = codeOf('apps/web/server/api/people/index.get.ts')
    assert.match(list, /departmentLeaderPersonIds\(event, scope\)/)
    assert.match(list, /deptPersonFilter/)
    for (const rel of [
      'apps/web/server/api/people/[id].get.ts',
      'apps/web/server/api/people/[id].patch.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /departmentLeaderPersonIds\(event, scope\)/)
      assert.match(src, /Person not found in your assigned departments/)
    }
  })
})
