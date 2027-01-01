/**
 * Batch 168 contract — remaining structural items: department-leader scoping
 * for tasks/visitors, deliberate attendance-sheet matrix alignment and shared
 * mobile table scroll strategy.
 *
 * Run: node --test tests/web/20270101-batch168-structural-items.contract.mjs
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

describe('batch 168 — department-leader derived scope', () => {
  it('derives task and visitor predicates from department membership', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /export async function departmentLeaderTaskScopeFilter/)
    assert.match(portal, /export async function departmentLeaderVisitorScopeFilter/)
    assert.match(portal, /assignee_user: \{ _eq: scope\.session\.user\.id \}/)
    assert.match(portal, /created_by: \{ _eq: scope\.session\.user\.id \}/)
    assert.match(portal, /assignee_person: \{ _in: ids \}/)
    assert.match(portal, /follow_up_owner: \{ _in: people \}/)
    assert.match(portal, /invited_by: \{ _in: people \}/)
    assert.match(portal, /person: \{ _in: people \}/)
  })

  it('applies task scope to list, export-visible detail and mutation routes', () => {
    assert.match(
      codeOf('apps/web/server/api/tasks/index.get.ts'),
      /departmentLeaderTaskScopeFilter\(event, scope\)/,
    )
    for (const rel of [
      'apps/web/server/api/tasks/[id].get.ts',
      'apps/web/server/api/tasks/[id].patch.ts',
      'apps/web/server/api/tasks/[id].delete.ts',
      'apps/web/server/api/tasks/[id]/raci.patch.ts',
      'apps/web/server/api/tasks/[id]/resolve.post.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /departmentLeaderTaskScopeFilter\(event, scope\)/, rel)
      assert.match(src, /mergeFilters\(/, `${rel} merges filters`)
    }
  })

  it('applies visitor scope to list, detail, edit, assign and follow-up reads', () => {
    assert.match(
      codeOf('apps/web/server/api/visitors/index.get.ts'),
      /departmentLeaderVisitorScopeFilter\(event, scope\)/,
    )
    for (const rel of [
      'apps/web/server/api/visitors/[id].get.ts',
      'apps/web/server/api/visitors/[id].patch.ts',
      'apps/web/server/api/visitors/assign.post.ts',
      'apps/web/server/api/visitors/follow-ups.get.ts',
    ]) {
      const src = codeOf(rel)
      assert.match(src, /departmentLeaderVisitorScopeFilter\(event, scope\)/, rel)
      assert.match(src, /mergeFilters\(scopeFilter\(scope\), deptScope\)/, rel)
    }
  })

  it('aligns the attendance-sheet matrix entry with the branch-based schema', () => {
    const matrix = codeOf('packages/shared/src/role-matrix.ts')
    const start = matrix.indexOf('[COLLECTIONS.attendanceSheets]: {')
    assert.notEqual(start, -1)
    const block = matrix.slice(start, start + 350)
    assert.match(block, /department_leader: \[CRU, 'own_branch'\]/)
    assert.doesNotMatch(block, /department_leader: \[CRU, 'own_department'\]/)
  })
})

describe('batch 168 — shared mobile table strategy', () => {
  it('keeps wrapped tables readable with horizontal momentum scrolling on phones', () => {
    const css = read('apps/web/assets/css/main.css')
    assert.match(css, /@media \(max-width: 767px\)/)
    assert.match(css, /\.overflow-x-auto > table/)
    assert.match(css, /min-width: 44rem/)
    assert.match(css, /-webkit-overflow-scrolling: touch/)
  })
})
