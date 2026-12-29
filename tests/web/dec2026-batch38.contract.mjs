/**
 * AFC-1476 Dec 2026 batch 38 contract:
 * - Every positional role starts with ZERO modules until an administrator
 *   ticks and saves them in Admin -> Role modules.
 * - Department/group placements no longer widen the member's branch/area
 *   scope (fixes a branch youth official seeing the area Youth dashboard).
 * - Positional-only member accounts see only the exact departments/groups
 *   assigned to them and only the configured module APIs/tabs.
 * - Branch/zone scopes do not include area-level youth officer rows.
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

describe('Zero-by-default role module configuration', () => {
  it('starts every Youth, Department and Group role at zero modules', () => {
    const util = codeOf('apps/web/server/utils/position-modules.ts')
    assert.match(util, /const emptyRoleModules =/)
    assert.match(
      util,
      /youth: emptyRoleModules\('youth'\),\s*department: emptyRoleModules\('department'\),\s*group: emptyRoleModules\('group'\)/,
    )
    assert.doesNotMatch(util, /youth_leader: \[\.\.\.YOUTH_ALL_KEYS\]/)
    assert.doesNotMatch(util, /leader: \[\.\.\.DEPT_ALL_KEYS\]/)
    assert.match(
      read('apps/web/server/utils/position-modules.ts'),
      /Every role starts with zero modules/,
    )
    // Missing config falls back to an empty list, never a default preset.
    assert.match(util, /\(config\.youth\[roleKey\] \?\? \[\]\)/)
    assert.match(util, /\(config\[kind\]\[roleKey\] \?\? \[\]\)/)
  })

  it('keeps automatic full Youth access for area youth leaders/overseers only', () => {
    const util = codeOf('apps/web/server/utils/position-modules.ts')
    assert.match(util, /\(areaRes\.data \?\? \[\]\)\.length > 0 \|\|/)
    assert.match(
      util,
      /String\(row\.scope_level \?\? ''\) === 'area' &&[\s\S]*?'youth_leader'[\s\S]*?'youth_head'[\s\S]*?includes\(normalizeRoleKey\(row\.role\)\)/,
    )
    assert.match(util, /youthAreaLeader\s*\n?\s*\? \[\.\.\.YOUTH_ALL_KEYS\]/)
  })

  it('admin page tells admins access starts at zero and is reachable from navigation', () => {
    const page = codeOf('apps/web/pages/admin/role-modules.vue')
    assert.match(page, /starts at zero for every role/)
    assert.match(
      page,
      /Choose which modules each Youth, Department and Group role may open/,
    )
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /label: 'Role modules'/)
    assert.match(nav, /to: '\/admin\/role-modules'/)
    const roles = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(roles, /Role → modules/)
  })
})

describe('Positional scope is fail-closed and branch-only', () => {
  it('does not expand portal scope from department/group placements', () => {
    const util = codeOf('apps/web/server/utils/position-modules.ts')
    assert.doesNotMatch(util, /scopeBranchIds/)
    assert.doesNotMatch(util, /if \(needsBranchLookup\)/)
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.doesNotMatch(portal, /positionalAccess\.scopeBranchIds/)
    assert.match(portal, /positionalAccess,\s*positionalOnly,/)
  })

  it('filters department APIs to assigned department ids and module keys', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /export function positionalDepartmentModules/)
    assert.match(portal, /export function positionalDepartmentIds/)
    assert.match(portal, /export function positionalDepartmentAllows/)
    assert.match(portal, /export function requirePositionalDepartmentModule/)
    assert.match(portal, /const positionalIds = positionalDepartmentIds\(scope\)/)
    assert.match(portal, /code: 'positional_module_forbidden'/)

    const list = codeOf('apps/web/server/api/departments/index.get.ts')
    assert.match(list, /positionalDepartmentIds\(scope\)/)
    assert.match(list, /positionalIdFilter/)
    assert.match(list, /scope\.positionalOnly \? undefined : scopeFilter\(scope\)/)

    const detail = codeOf('apps/web/server/api/departments/[id].get.ts')
    assert.match(detail, /requirePositionalDepartmentModule\(scope, id\)/)
    assert.match(detail, /positionalDepartmentAllows\(scope, id, 'members'\)/)
    assert.match(detail, /member_count: memberCount/)

    const purse = codeOf('apps/web/server/utils/department-purse.ts')
    assert.match(purse, /if \(scope\.positionalOnly\) return positionalDepartmentAllows/)
    assert.match(
      purse,
      /positionalDepartmentAllows\(scope, department\.id, options\.moduleKey\)/,
    )
  })

  it('enforces each department/group workspace module on its APIs', () => {
    const checks = [
      [
        'apps/web/server/api/departments/[id]/members.post.ts',
        /requirePositionalDepartmentModule\(scope, id, 'members'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/members.delete.ts',
        /requirePositionalDepartmentModule\(scope, id, 'members'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/celebrations.get.ts',
        /requirePositionalDepartmentModule\(scope, departmentId, 'celebrations'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/announcements.get.ts',
        /requirePositionalDepartmentModule\(scope, departmentId, 'announcements'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/announcements.post.ts',
        /requirePositionalDepartmentModule\(scope, departmentId, 'announcements'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/guides.get.ts',
        /requirePositionalDepartmentModule\(scope, id, 'guides'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/guides.post.ts',
        /requirePositionalDepartmentModule\(scope, id, 'guides'\)/,
      ],
      [
        'apps/web/server/api/departments/[id]/guides/[guideId].patch.ts',
        /requirePositionalDepartmentModule\(scope, id, 'guides'\)/,
      ],
      ['apps/web/server/api/department-purse/accounts.get.ts', /moduleKey: 'purse'/],
      [
        'apps/web/server/api/department-purse/accounts.post.ts',
        /requirePositionalDepartmentModule\(scope, form\.department, 'purse'\)/,
      ],
      [
        'apps/web/server/api/department-purse/transactions.get.ts',
        /requirePositionalDepartmentModule\(scope, department\.id, 'purse'\)/,
      ],
      [
        'apps/web/server/api/department-purse/transactions.post.ts',
        /requirePositionalDepartmentModule\(scope, department\.id, 'purse'\)/,
      ],
      [
        'apps/web/server/api/department-purse/transactions/[id].patch.ts',
        /requirePositionalDepartmentModule\(scope, department\.id, 'purse'\)/,
      ],
      [
        'apps/web/server/api/department-purse/transactions/[id].delete.ts',
        /requirePositionalDepartmentModule\(scope, department\.id, 'purse'\)/,
      ],
      [
        'apps/web/server/api/department-purse/transactions/receipt.get.ts',
        /requirePositionalDepartmentModule\(scope, department\.id, 'purse'\)/,
      ],
    ]
    for (const [rel, pattern] of checks) {
      assert.match(codeOf(rel), pattern, rel)
    }

    const patch = codeOf('apps/web/server/api/departments/[id].patch.ts')
    assert.match(patch, /keys\.some\(\(key\) => key !== 'funds_enabled'\)/)
    assert.match(patch, /scope\.positionalOnly/)
    const archive = codeOf('apps/web/server/api/departments/[id]/archive.post.ts')
    assert.match(archive, /Your role cannot archive departments or groups/)
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /!permissions\.positionalOnly\.value/)
  })

  it('does not leak area or zone officer rows to a branch-scoped dashboard', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(
      access,
      /positionalAccess\?\.youthRoles\.length \|\| positionalAccess\?\.youthAreaLeader/,
    )
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /function youthBlockedForPastor/)
    assert.match(sections, /if \(youthBlockedForPastor\(access\)\) return \[\]/)
    assert.match(sections, /if \(access\.isYouthOfficer\) \{/)
    assert.match(
      sections,
      /YOUTH_MODULE_LINKS\.filter\(\(item\) => configured\.has\(item\.key\)\)/,
    )
    assert.match(sections, /!access\.isYouthOfficer \|\|/)
    assert.match(
      sections,
      /\(access\.youthModuleKeys \?\? \[\]\)\.includes\('youth_monthly_reports'\)/,
    )
    assert.match(
      sections,
      /\(access\.youthModuleKeys \?\? \[\]\)\.includes\('youth_officers'\)/,
    )

    const officers = codeOf('apps/web/server/utils/youth-officers.ts')
    assert.match(officers, /if \(row\.scope_level === 'area'\) return false/)
    assert.match(
      officers,
      /if \(row\.scope_level === 'zone'\) \{\s*return scope\.zoneIds\.length > 0 && zoneSet\.has\(zone\)/,
    )
    assert.doesNotMatch(
      officers,
      /if \(row\.scope_level === 'area' && scope\.areaId && String\(row\.area\) === scope\.areaId\)/,
    )
  })
})
