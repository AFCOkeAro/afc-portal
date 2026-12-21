/**
 * AFC-1476 Dec 2026 batch 37 contract:
 * - Admin-configurable role -> modules for Youth, Department and Group roles
 *   (not per person like event organisers); area youth leaders/overseers get
 *   all Youth modules.
 * - Telegram shows configured Youth module tiles and per-department/group
 *   workspace tiles for the roles' selected modules.
 * - Member accounts with positional module access can open the embedded
 *   portal pages/APIs without a staff role.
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

describe('Role module configuration storage and admin UI', () => {
  it('ships migration 0251 with rollback and app grants', () => {
    const up = read(
      'services/directus/schema/migrations/20261222_0251_position_module_access.sql',
    )
    assert.match(up, /CREATE TABLE IF NOT EXISTS position_module_access/)
    assert.match(up, /scope_kind.*CHECK.*youth.*department.*group/s)
    assert.match(up, /UNIQUE \(scope_kind, role_key\)/)
    assert.match(
      up,
      /GRANT SELECT, INSERT, UPDATE ON position_module_access TO directus_app/,
    )
    const down = read(
      'services/directus/schema/migrations/rollback/20261222_0251_position_module_access.down.sql',
    )
    assert.match(down, /DROP TABLE IF EXISTS position_module_access/)
  })

  it('defines youth, department and group role catalogs and defaults', () => {
    const util = codeOf('apps/web/server/utils/position-modules.ts')
    for (const key of ['youth_leader', 'secretary', 'care_empowerment', 'pocs']) {
      assert.match(util, new RegExp(`key: '${key}'`), key)
    }
    for (const key of ['leader', 'assistant', 'treasurer', 'secretary', 'member']) {
      assert.match(util, new RegExp(`key: '${key}'`), key)
    }
    assert.match(util, /export const YOUTH_POSITION_MODULES/)
    assert.match(util, /export const DEPARTMENT_POSITION_MODULES/)
    assert.match(util, /Youth Purse/)
    assert.match(util, /POCs/)
    assert.match(util, /label: 'Announcements'/)
    assert.match(util, /label: 'Guides'/)
    assert.match(util, /youthAreaLeader\s*\n?\s*\? \[\.\.\.YOUTH_ALL_KEYS\]/)
    assert.match(util, /scope_level \?\? ''\) === 'area'/)
    assert.match(util, /\/items\/youth_pocs/)
    assert.match(util, /\/items\/people_departments/)
    assert.match(util, /department_type.*=== 'group'/)
    assert.match(util, /position_module_access/)
  })

  it('exposes guarded admin GET/PUT APIs and a checkbox UI page', () => {
    const get = codeOf('apps/web/server/api/admin/role-modules.get.ts')
    assert.match(get, /requireArea\(event\)/)
    assert.match(get, /loadPositionModuleConfig/)
    const put = codeOf('apps/web/server/api/admin/role-modules.put.ts')
    assert.match(put, /requireArea\(event\)/)
    assert.match(put, /\/items\/position_module_access/)
    assert.match(put, /forgetPositionModuleCache\(\)/)
    const pageRel = 'apps/web/pages/admin/role-modules.vue'
    assert.ok(existsSync(path.join(root, pageRel)))
    const page = codeOf(pageRel)
    assert.match(page, /Role modules/)
    assert.match(page, /\/api\/admin\/role-modules/)
    assert.match(page, /toggleModule/)
    assert.match(
      page,
      /Area youth leaders and area overseers always have every Youth module/,
    )
    const roles = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(roles, /to="\/admin\/role-modules"/)
  })
})

describe('Telegram and portal honor positional role modules', () => {
  it('adds configured youth modules and department/group sections in Telegram', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /resolvePositionalAccess\(event, token, recipient\.personId\)/)
    assert.match(access, /youthModuleKeys: positionalAccess\?\.youthModules/)
    assert.match(access, /departmentAssignments: positionalAccess\?\.departments/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(
      sections,
      /const configured = new Set\(access\.youthModuleKeys \?\? \[\]\)/,
    )
    assert.match(sections, /if \(configured\.has\(item\.key\)\)/)
    assert.match(sections, /function departmentModuleSections/)
    assert.match(
      sections,
      /to: `\/departments\/\$\{assignment\.id\}\?tab=\$\{entry\.key\}`/,
    )
    assert.match(
      sections,
      /const departmentSections = departmentModuleSections\(access\)/,
    )
    assert.match(sections, /!\(access\.youthModuleKeys\?\.length > 0\)/)
  })

  it('injects positional grants/scopes into portal and /me/permissions', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(
      portal,
      /resolvePositionalAccess\(event, lookupToken, session\.user\.personId\)/,
    )
    assert.match(portal, /positionalAccess\.scopeBranchIds/)
    assert.match(
      portal,
      /if \(positionalAccess\?\.grants\.length\) customGrants\.push\(\.\.\.positionalAccess\.grants\)/,
    )
    const perms = codeOf('apps/web/server/api/me/permissions.get.ts')
    assert.match(perms, /resolvePositionalAccess/)
    assert.match(perms, /positionalAccess = Boolean\(positional\?\.grants\.length\)/)
    assert.match(perms, /positionalOnly/)
    assert.match(perms, /youthModules/)
    assert.match(perms, /departmentModules/)
    assert.match(perms, /positionalAccess,/)
  })

  it('lets positional member accounts open their selected embedded modules', () => {
    const auth = codeOf('apps/web/middleware/auth.global.ts')
    assert.match(auth, /positionalRouteAllowed/)
    assert.match(auth, /if \(!memberCapabilities\.positionalAccess\)/)
    assert.match(auth, /capabilities\.positionalOnly/)
    const staff = codeOf('apps/web/middleware/staff.ts')
    assert.match(staff, /const permissions = usePermissions\(\)/)
    assert.match(staff, /capabilities\?\.positionalAccess/)
    const composable = codeOf('apps/web/composables/usePermissions.ts')
    for (const field of [
      'positionalAccess',
      'positionalOnly',
      'youthModules',
      'departmentModules',
    ]) {
      assert.match(composable, new RegExp(field), field)
    }
    const route = codeOf('apps/web/utils/positional-modules.ts')
    assert.match(route, /export function youthModuleForPath/)
    assert.match(route, /export function positionalRouteAllowed/)
    assert.match(route, /\/youth\/trackers\/pocs.*youth_pocs/)
    const deptPage = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(deptPage, /positionalDepartmentModules/)
    assert.match(deptPage, /permissions\.departmentModules\.value/)
    assert.match(deptPage, /positionalDepartmentModules\.value\.includes\(entry\.value\)/)
  })
})
