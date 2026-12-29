/**
 * AFC-1476 Dec 2026 batch 55 contract:
 * - Area ministry membership + branch child membership (migration 0245) are
 *   both real rows, but the person profile and People list must collapse the
 *   branch child into its parent unit so one person does not look duplicated.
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

describe('Department memberships collapse branch children into parent units', () => {
  it('people detail API returns the parent_department relation', () => {
    const route = codeOf('apps/web/server/api/people/[id].get.ts')
    assert.match(
      route,
      /fields: \['id', 'name', 'parent_department', 'branch', 'zone', 'area'\]/,
    )
    assert.match(route, /parent_department: department\.parent_department/)
    assert.match(read('apps/web/types/portal.ts'), /parent_department\?: string \| null/)
  })

  it('person profile groups branch child under its area parent', () => {
    const page = codeOf('apps/web/pages/people/[id].vue')
    assert.match(page, /const parent = membership\.parent_department/)
    assert.match(page, /const anchor = parent \?\? membership/)
    assert.match(page, /const key = anchor\.name\.trim\(\)\.toLowerCase\(\)/)
    assert.match(page, /const leadershipRoleCount = computed/)
    assert.match(page, /\{\{ leadershipRoleCount \}\} role/)
    assert.match(page, /departmentScopeLabel/)
  })

  it('people list department column dedupes parent + branch child names', () => {
    const route = codeOf('apps/web/server/api/people/index.get.ts')
    assert.match(route, /fields: \['id', 'name', 'parent_department'\]/)
    assert.match(route, /department\.parent_department &&/)
    assert.match(route, /linkedSet\.has\(department\.parent_department\)/)
    assert.match(route, /continue/)
    assert.match(route, /row\.department_names = names\.sort/)
  })
})
