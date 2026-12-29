/**
 * AFC-1476 Dec 2026 batch 3 contract:
 * - Tanimowo report-mode save + youth-only event filtering
 * - Admin password-link action (people profile + roles table) and user-only staff tokens
 * - Staff with a person link can update their own church record
 * - Group role bulk assignment in Roles & permissions
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('Telegram report mode and youth-only filters', () => {
  it('people profile saves telegram_report_mode alongside chat id', () => {
    const page = read('apps/web/pages/people/[id].vue')
    assert.match(page, /telegram_report_mode: telegramReportMode\.value/)
    assert.match(page, /Send set-password link/)
    assert.match(page, /send-password-link/)
  })

  it('youth-only report and bot events filter by audience or youth event type', () => {
    const bot = read('apps/web/server/utils/telegram-bot.ts')
    assert.match(bot, /loadBotUpcomingEvents\([\s\S]*?youthOnly = false/)
    assert.match(bot, /audience: \{ _eq: 'youth' \}/)
    assert.match(bot, /event_type: \{ _eq: 'youth' \}/)
    assert.match(bot, /recipient\.youthOnly/)
    const mini = read('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /loadBotUpcomingEvents\([\s\S]{0,240}?recipient\.youthOnly/)
    const report = read('apps/web/server/utils/pastor-report.ts')
    assert.match(report, /audience: \{ _eq: 'youth' \}/)
    assert.match(report, /event_type: \{ _eq: 'youth' \}/)
  })
})

describe('password links for staff and existing records', () => {
  it('adds user-only staff reset token migration and test', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'services/directus/schema/migrations/20261219_0228_password_link_user_tokens.sql',
        ),
      ),
    )
    assert.ok(existsSync(path.join(root, 'tests/db/173_password_link_user_tokens.sql')))
    const migration = read(
      'services/directus/schema/migrations/20261219_0228_password_link_user_tokens.sql',
    )
    assert.match(migration, /ALTER COLUMN person DROP NOT NULL/)
    assert.match(migration, /directus_user uuid/)
    assert.match(migration, /member_password_reset_tokens_subject_check/)
  })

  it('account setup link supports person or directus user subjects', () => {
    const link = read('apps/web/server/utils/account-setup-link.ts')
    assert.match(link, /userId\?: string \| null/)
    assert.match(link, /directus_user: userId/)
    const reset = read('apps/web/server/api/auth/member-password/reset.post.ts')
    assert.match(reset, /directus_user/)
    assert.match(reset, /tokenPurpose === 'staff' && row\.directus_user/)
    const staffForgot = read('apps/web/server/api/auth/staff-password/request.post.ts')
    assert.match(staffForgot, /userId: user\.id/)
  })

  it('admin can send a password link from a user row or person profile', () => {
    assert.ok(
      existsSync(
        path.join(
          root,
          'apps/web/server/api/admin/users/[id]/send-password-link.post.ts',
        ),
      ),
    )
    assert.ok(
      existsSync(
        path.join(root, 'apps/web/server/api/people/[id]/send-password-link.post.ts'),
      ),
    )
    const peopleLink = read('apps/web/server/api/people/[id]/send-password-link.post.ts')
    assert.match(peopleLink, /MEMBER_NO_ACCESS_ROLE/)
    assert.match(peopleLink, /created_login/)
    const roles = read('apps/web/pages/admin/roles.vue')
    assert.match(roles, /send-password-link/)
    assert.match(roles, /Send password link/)
  })
})

describe('staff member self-service and group role assignment', () => {
  it('staff with a person link may open member self-service routes', () => {
    const guard = read('apps/web/middleware/auth.global.ts')
    assert.match(guard, /if \(isMemberRoute\) \{[\s\S]*?session\.user\.personId/)
    assert.match(guard, /if \(isPublic\(to\.path\) && to\.path !== '\/'\) return/)
    const menu = read('apps/web/layouts/default.vue')
    assert.match(menu, /My church profile/)
    assert.match(menu, /\/my\/church-profile/)
    assert.match(menu, /My personal profile/)
    assert.match(menu, /\/member\/profile/)
    const settings = read('apps/web/pages/settings.vue')
    assert.match(settings, /My church profile/)
    assert.match(settings, /My personal profile/)
  })

  it('roles page supports applying a role to several selected people at once', () => {
    const roles = read('apps/web/pages/admin/roles.vue')
    assert.match(roles, /selectedUserIds/)
    assert.match(roles, /applyBulkRole/)
    assert.match(roles, /Apply to selected/)
    assert.match(roles, /toggleAllVisible/)
  })
})

describe('zone-scoped staff branch visibility and coverage', () => {
  it('map endpoint repeats portal scope on zones, branches and child collections', () => {
    const map = read('apps/web/server/api/map/index.get.ts')
    assert.match(map, /scopeZoneIds\(event, scope\)/)
    assert.match(map, /branchCollectionScope\(scope\)/)
    assert.match(map, /filter: zoneFilter/)
    assert.match(map, /filter: branchScope/)
    assert.match(map, /filter: childScope/)
    assert.match(map, /filter: centreScope/)
    assert.match(map, /scopeFilter\(scope\)/)
    assert.match(map, /visibleAreas/)
  })

  it('zone admin coverage never widens to area-wide user matching', () => {
    const coverage = read('apps/web/server/utils/access-coverage.ts')
    assert.match(
      coverage,
      /coverage\.role === 'area_admin' && allowedAreaIds\(coverage\)\.has\(user\.area\)/,
    )
  })

  it('roles branch picker follows the selected zone and login expands zone branches', () => {
    const roles = read('apps/web/pages/admin/roles.vue')
    assert.match(roles, /branchOptionsForZone/)
    assert.match(roles, /editBranchItems/)
    assert.match(roles, /addBranchItems/)
    assert.match(roles, /Branch choices follow the selected zone/)
    const login = read('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /zoneBranches/)
    assert.match(login, /filter: \{ zone: \{ _in: zoneIds \} \}/)
  })
})

describe('mini app program coverage and newcomer management', () => {
  it('exposes role-gated coverage and newcomer permissions', () => {
    const access = read('apps/web/server/utils/telegram-mini-access.ts')
    for (const flag of [
      'canViewCoverage',
      'canManageNewcomers',
      'canCreateNewcomer',
      'canLogNewcomerFollowUp',
      'canAdvanceNewcomerJourney',
    ]) {
      assert.match(access, new RegExp(flag))
    }
    const mini = read('apps/web/server/api/telegram/mini.get.ts')
    assert.match(mini, /canViewCoverage: miniAccess\?\.canViewCoverage/)
    assert.match(mini, /canManageNewcomers: miniAccess\?\.canManageNewcomers/)
  })

  it('shares youth coverage builder and adds mini coverage endpoint', () => {
    assert.ok(existsSync(path.join(root, 'apps/web/server/utils/youth-coverage.ts')))
    const util = read('apps/web/server/utils/youth-coverage.ts')
    assert.match(util, /export async function buildYouthOfficerCoverage/)
    const portalRoute = read('apps/web/server/api/youth/officers/coverage.get.ts')
    assert.match(portalRoute, /buildYouthOfficerCoverage/)
    const miniRoute = read('apps/web/server/api/telegram/mini/coverage.get.ts')
    assert.match(miniRoute, /canViewCoverage/)
    assert.match(miniRoute, /buildYouthOfficerCoverage/)
  })

  it('adds mini newcomer list, create, follow-up and journey endpoints', () => {
    for (const file of [
      'apps/web/server/api/telegram/mini/newcomers.get.ts',
      'apps/web/server/api/telegram/mini/newcomers.post.ts',
      'apps/web/server/api/telegram/mini/newcomers/follow-up.post.ts',
      'apps/web/server/api/telegram/mini/newcomers/journey.post.ts',
    ]) {
      assert.ok(existsSync(path.join(root, file)), file)
    }
    const list = read('apps/web/server/api/telegram/mini/newcomers.get.ts')
    assert.match(list, /canManageNewcomers/)
    assert.match(list, /buildFunnelForScope/)
    const create = read('apps/web/server/api/telegram/mini/newcomers.post.ts')
    assert.match(create, /visitorFormSchema/)
    assert.match(create, /canCreateNewcomer/)
    assert.match(create, /miniBranchInScope/)
    const follow = read('apps/web/server/api/telegram/mini/newcomers/follow-up.post.ts')
    assert.match(follow, /followUpFormSchema/)
    assert.match(follow, /canLogNewcomerFollowUp/)
    const journey = read('apps/web/server/api/telegram/mini/newcomers/journey.post.ts')
    assert.match(journey, /journeyAdvanceSchema/)
    assert.match(journey, /canAdvanceNewcomerJourney/)
  })

  it('renders coverage and newcomer tabs with capture and follow-up actions', () => {
    const page = read('apps/web/pages/telegram/app.vue')
    assert.match(page, /activeTab === 'coverage'/)
    assert.match(page, /activeTab === 'newcomers'/)
    assert.match(page, /Program coverage/)
    assert.match(page, /Newcomer management/)
    assert.match(page, /Record a newcomer/)
    assert.match(page, /Log follow-up/)
    assert.match(page, /Advance journey/)
    assert.match(page, /\/api\/telegram\/mini\/coverage/)
    assert.match(page, /\/api\/telegram\/mini\/newcomers\/follow-up/)
    assert.match(page, /\/api\/telegram\/mini\/newcomers\/journey/)
  })
})

describe('branch + zone scope semantics', () => {
  it('rejects a branch outside the selected zone and keeps branch-only scope single-branch', () => {
    const patch = read('apps/web/server/api/admin/users/[id].patch.ts')
    assert.match(patch, /That branch is not in the selected zone/)
    assert.match(patch, /if \(!area\) area = branchArea/)
    const post = read('apps/web/server/api/admin/users/index.post.ts')
    assert.match(post, /That branch is not in the selected zone/)
    assert.match(post, /Zone-only coverage stays zone-only/)
    assert.match(post, /branch-only coverage stays branch-only/)
    const roles = read('apps/web/pages/admin/roles.vue')
    assert.match(roles, /A zone grant gives access to every branch in that zone/)
  })
})
