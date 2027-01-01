/**
 * Batch 166 contract — remaining QA follow-ups: starter modules, department
 * workspace scoping/lazy-loading and staff department-leader guardrails.
 *
 * Run: node --test tests/web/20270101-batch166-remaining-qa.contract.mjs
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

describe('batch 166 — Role modules starter set and active warnings', () => {
  it('returns active Leader/Assistant counts by scope kind', () => {
    const api = codeOf('apps/web/server/api/admin/role-modules.get.ts')
    assert.match(api, /activeCounts/)
    assert.match(api, /people_departments/)
    assert.match(api, /role: \{ _in: \['leader', 'assistant'\] \}/)
    assert.match(api, /row\.department_type === 'group' \? 'group' : 'department'/)
  })

  it('offers a one-click Leader/Assistant starter set and warns when active roles have none', () => {
    const page = codeOf('apps/web/pages/admin/role-modules.vue')
    assert.match(page, /STARTER_SETS/)
    assert.match(page, /function applyStarterSet\(\)/)
    assert.match(page, /Apply Leader & Assistant starter set/)
    assert.match(page, /unconfiguredActiveCount/)
    assert.match(
      page,
      /active Leader\/Assistant member\(s\) currently have no modules enabled/,
    )
    assert.match(
      page,
      /leader: \['overview', 'members', 'celebrations', 'announcements', 'purse', 'guides'\]/,
    )
    assert.match(page, /assistant: \['overview', 'members', 'announcements'\]/)
  })
})

describe('batch 166 — department workspace and staff leader guardrails', () => {
  it('lazy-loads department modules only when enabled/permitted', () => {
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /positionalDepartmentModules = computed/)
    assert.match(page, /positionalModuleEnabled\('guides'\)/)
    assert.match(page, /positionalModuleEnabled\('celebrations'\)/)
    assert.match(page, /positionalModuleEnabled\('announcements'\)/)
    assert.match(page, /!positionalModuleEnabled\('purse'\)/)
    assert.match(page, /function loadDepartmentPurse/)
    assert.match(
      page,
      /canManageDept\.value\s*\n?\s*\? api\.get<Array<\{ id: string; name: string \}>>\('\/api\/areas'\)/,
    )
    assert.match(page, /parentDeptRows/)
    assert.match(page, /canManageDept\.value[\s\S]{0,120}\/api\/departments\?limit=100/)
  })

  it('blocks staff department leaders from archiving or bypassing announcement permissions', () => {
    const archive = codeOf('apps/web/server/api/departments/[id]/archive.post.ts')
    assert.match(
      archive,
      /scope\.roles\.includes\('department_leader'\) && !scope\.isArea/,
    )
    assert.match(archive, /department_archive_forbidden/)
    const engagement = codeOf('apps/web/server/utils/department-engagement.ts')
    assert.doesNotMatch(
      engagement,
      /can\(scope, 'departments', 'update'\) \|\| can\(scope, 'announcements', 'create'\)/,
    )
    assert.match(engagement, /if \(can\(scope, 'announcements', 'create'\)\)/)
  })
})
