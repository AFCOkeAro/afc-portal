/**
 * AFC-1476 Dec 2026 batch 41 contract:
 * - Admin -> Role modules can add custom roles for Department and Group scopes
 *   as well as Youth.
 * - Global Department/Group custom roles can be assigned on people_departments
 *   memberships (migration 0253 updates the role guard), appear in the
 *   department/group Members role picker, and drive positional modules.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('Custom Department and Group roles', () => {
  it('ships migration 0253 allowing global custom roles on memberships', () => {
    const up = read(
      'services/directus/schema/migrations/20261222_0253_department_position_roles.sql',
    )
    assert.match(up, /CREATE OR REPLACE FUNCTION people_departments_validate_role/)
    assert.match(up, /FROM position_module_roles pr/)
    assert.match(up, /pr\.role_key = lower\(btrim\(NEW\.role\)\)/)
    assert.match(
      up,
      /pr\.scope_kind = CASE\s+WHEN d\.department_type = 'group' THEN 'group'\s+ELSE 'department'\s+END/,
    )
    const down = read(
      'services/directus/schema/migrations/rollback/20261222_0253_department_position_roles.down.sql',
    )
    assert.match(down, /CREATE OR REPLACE FUNCTION people_departments_validate_role/)
    assert.doesNotMatch(down, /position_module_roles/)
  })

  it('allows custom roles for every module scope and resolves them on memberships', () => {
    const util = codeOf('apps/web/server/utils/position-modules.ts')
    assert.doesNotMatch(util, /Custom roles can currently be added for Youth roles/)
    assert.match(
      util,
      /if \(!\[\s*'youth',\s*'department',\s*'group',\s*'outreach',\s*'treasurer'[^\]]*\]\.includes\(kind\)\)/,
    )
    assert.match(util, /const roleDefs = roleCatalog\[kind\]/)
    assert.match(util, /custom: true/)

    const page = codeOf('apps/web/pages/admin/role-modules.vue')
    assert.match(page, /Add a \{\{ addRoleHeading \}\} role/)
    assert.doesNotMatch(page, /v-if="activeScope\.kind === 'youth'" class="mt-4"/)
    assert.match(page, /async function addScopeRole\(\)/)
    assert.match(page, /scope_kind: scope\.kind/)
    assert.match(page, /addRoleHint/)
    assert.match(page, /Department and Group roles such as Facilitators/)
  })

  it('exposes global custom roles in the department/group Members picker and API', () => {
    const endpointRel = 'apps/web/server/api/departments/role-options.get.ts'
    assert.ok(existsSync(path.join(root, endpointRel)))
    const endpoint = codeOf(endpointRel)
    assert.match(endpoint, /loadCustomPositionRoles/)
    assert.match(
      endpoint,
      /return \{ data: \{ department: roles\.department, group: roles\.group \} \}/,
    )
    assert.match(endpoint, /requireCan\(scope, 'departments', 'read'\)/)

    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /\/api\/departments\/role-options/)
    assert.match(page, /syncedGlobalRoles/)
    assert.match(page, /positionScopeKind/)
    assert.match(page, /Configured in Admin → Role modules/)
    assert.match(page, /\.\.\.local,\s*\.\.\.global/)

    const rolesUtil = codeOf('apps/web/server/utils/department-roles.ts')
    assert.match(rolesUtil, /globalRoleKeys: readonly string\[\] = \[\]/)
    assert.match(rolesUtil, /globalRoleKeys\.find/)
    assert.match(rolesUtil, /if \(globalMatch\) return globalMatch\.toLowerCase\(\)/)

    const members = codeOf('apps/web/server/api/departments/[id]/members.post.ts')
    assert.match(
      members,
      /fields: \[\s*'id',\s*'name',[\s\S]*?'department_type',\s*'custom_roles',?\s*\]/,
    )
    assert.match(members, /loadCustomPositionRoles\(event, roleToken, roleKind\)/)
    assert.match(
      members,
      /resolveDepartmentMemberRole\(\s*parsed\.data\.role,\s*department\.custom_roles,\s*positionRoles\[roleKind\]\.map/,
    )
  })
})
