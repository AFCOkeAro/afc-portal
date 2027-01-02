/**
 * Regression contract: Pastors can file leave on Telegram without a portal
 * login and can view every department/group in their branch scope.
 *
 * Run: node --test tests/web/20270102-batch174-pastor-telegram-leave-departments.contract.mjs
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

describe('batch 174 — Pastor leave requests on Telegram', () => {
  it('allows person-linked Pastor filings without requester_user via migration 0319', () => {
    const up = read(
      'services/directus/schema/migrations/20270102_0319_leave_pastor_requester.sql',
    )
    assert.match(up, /ALTER COLUMN requester_user DROP NOT NULL/)
    const down = read(
      'services/directus/schema/migrations/rollback/20270102_0319_leave_pastor_requester.down.sql',
    )
    assert.match(down, /requester_user IS NULL/)
    assert.match(down, /ALTER COLUMN requester_user SET NOT NULL/)
  })

  it('accepts Telegram leave from a linked Pastor profile and stamps optional user ids', () => {
    const get = codeOf('apps/web/server/api/telegram/mini/leave.get.ts')
    assert.match(get, /can_create: Boolean\(access\.userId \|\| access\.personId\)/)
    const post = codeOf('apps/web/server/api/telegram/mini/leave.post.ts')
    assert.doesNotMatch(
      post,
      /requireTelegramLeaveAccess\(event, \{ requireUser: true \}\)/,
    )
    assert.match(post, /requester_user: access\.userId \?\? null/)
    assert.match(post, /created_by: access\.userId \?\? null/)
    assert.match(post, /actor_user: input\.access\.userId \?\? null/)
    assert.match(post, /if \(!access\.userId && !access\.personId\)/)
    const decision = codeOf(
      'apps/web/server/api/telegram/mini/leave/[id]/decision.post.ts',
    )
    assert.doesNotMatch(
      decision,
      /requireTelegramLeaveAccess\(event, \{ requireUser: true \}\)/,
    )
    assert.match(decision, /access\.userId \?\? access\.personId/)
  })
})

describe('batch 174 — Pastors view department and groups in their branch', () => {
  it('marks worker-role and pointer Pastors with read-only branch department scope', () => {
    const modules = codeOf('apps/web/server/utils/position-modules.ts')
    assert.match(modules, /isPastor: boolean/)
    assert.match(modules, /pastoralDepartmentView: boolean/)
    assert.match(modules, /workerRoles\.some\(\(role\) => \/pastor\/i\.test\(role\)\)/)
    assert.match(modules, /const pastoralDepartmentView = isPastor/)
    assert.match(modules, /g\('departments', 'read'\)/)
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /PASTORAL_DEPARTMENT_MODULES = \['overview', 'members'\]/)
    assert.match(portal, /function pastoralDepartmentViewer\(scope: PortalScope\)/)
    assert.match(portal, /if \(pastoralDepartmentViewer\(scope\)\) return null/)
    assert.match(portal, /if \(!pastoralDepartmentViewer\(scope\)\) return assigned/)
  })

  it('serves the native Telegram departments tab for Pastors and filters to branch scope', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(
      access,
      /const isPastorAny = isPastorLeader \|\| Boolean\(positionalAccess\?\.isPastor\)/,
    )
    assert.match(access, /canViewBranchDepartments/)
    assert.match(access, /isPastorAny \|\| staffLikeAccount/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /\| 'departments'/)
    assert.match(sections, /key: 'pastor-departments'/)
    assert.match(sections, /tab: 'departments'/)
    assert.match(sections, /allowed: \(access\) => access\.canViewBranchDepartments/)
    assert.match(
      sections,
      /if \(group\.key === 'departments' && access\.canViewBranchDepartments\) continue/,
    )
    assert.match(
      codeOf('apps/web/server/api/telegram/mini.get.ts'),
      /canViewBranchDepartments/,
    )
    const api = codeOf('apps/web/server/api/telegram/mini/departments.get.ts')
    assert.match(api, /verifyTelegramMiniRequest\(event\)/)
    assert.match(api, /resolveTelegramMiniAccess\(event, chatId\)/)
    assert.match(api, /canViewBranchDepartments/)
    assert.match(api, /function telegramDepartmentFilter\(access: TelegramMiniAccess\)/)
    assert.match(api, /access\.branches\.map\(\(branch\) => branch\.id\)/)
    assert.match(
      api,
      /const zoneLevel = access\.leaderLevel === 'zone' \|\| access\.leaderLevel === 'area'/,
    )
    assert.match(api, /status: \{ _eq: 'active' \}/)
    assert.match(api, /detailId/)
    const app = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(app, /canViewBranchDepartments\?: boolean/)
    assert.match(app, /\| 'departments'/)
    assert.match(app, /departments: 'Departments & Groups'/)
    assert.match(app, /async function loadTelegramDepartments\(\): Promise<void>/)
    assert.match(
      app,
      /async function toggleTelegramDepartment\(id: string\): Promise<void>/,
    )
    assert.match(app, /activeTab === 'departments'/)
    assert.match(app, /Departments and groups in your branch scope/)
  })

  it('lets pastoral member accounts open the portal departments list read-only', () => {
    const permissions = codeOf('apps/web/server/api/me/permissions.get.ts')
    assert.match(
      permissions,
      /const pastoralDepartmentView = positional\?\.pastoralDepartmentView === true/,
    )
    assert.match(permissions, /pastoralDepartmentView,/)
    const composable = codeOf('apps/web/composables/usePermissions.ts')
    assert.match(composable, /pastoralDepartmentView/)
    const routeGuard = codeOf('apps/web/utils/positional-modules.ts')
    assert.match(routeGuard, /capabilities\.pastoralDepartmentView === true/)
    const layout = codeOf('apps/web/layouts/default.vue')
    assert.match(
      layout,
      /pastoralDepartmentView: permissions\.pastoralDepartmentView\.value/,
    )
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /permissions\.pastoralDepartmentView\.value/)
    assert.match(page, /'overview', 'members'/)
    const shared = codeOf('packages/shared/src/permissions.ts')
    assert.match(shared, /pastoralDepartmentView\?: boolean/)
  })
})
