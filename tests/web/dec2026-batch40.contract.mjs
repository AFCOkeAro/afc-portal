/**
 * AFC-1476 Dec 2026 batch 40 contract:
 * - Custom Youth roles (e.g. Facilitators) can be added in Admin -> Role
 *   modules, configured per module, and assigned on Youth Officers.
 * - Academics gains tab 5. Coaching; all coaching sections move from the
 *   School Leavers page to /youth/trackers/coaching under the new
 *   campus_coaching module.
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

describe('Custom positional roles and coaching module', () => {
  it('ships migration 0252 for custom roles and relaxes youth officer role keys', () => {
    const up = read(
      'services/directus/schema/migrations/20261222_0252_custom_position_roles.sql',
    )
    assert.match(up, /CREATE TABLE IF NOT EXISTS position_module_roles/)
    assert.match(
      up,
      /CONSTRAINT position_module_roles_once UNIQUE \(scope_kind, role_key\)/,
    )
    assert.match(
      up,
      /GRANT SELECT, INSERT, UPDATE, DELETE ON position_module_roles TO directus_app/,
    )
    assert.match(up, /DROP CONSTRAINT IF EXISTS youth_officers_role_check/)
    assert.match(up, /CHECK \(role ~ '\^\[a-z0-9_\]\{1,80\}\$'\)/)
    assert.match(up, /CREATE OR REPLACE FUNCTION youth_officers_validate_role\(\)/)
    assert.match(
      up,
      /position_module_roles\s+WHERE scope_kind = 'youth' AND role_key = NEW\.role/,
    )
    assert.match(up, /CREATE TRIGGER youth_officers_role_catalog_check/)
    const down = read(
      'services/directus/schema/migrations/rollback/20261222_0252_custom_position_roles.down.sql',
    )
    assert.match(down, /DROP TABLE IF EXISTS position_module_roles/)
    assert.match(down, /CREATE OR REPLACE FUNCTION youth_officers_validate_role/)
    assert.match(down, /youth_head/)
  })

  it('adds the coaching module, custom role catalog helpers and route/link mapping', () => {
    const util = codeOf('apps/web/server/utils/position-modules.ts')
    assert.match(util, /'campus_coaching'/)
    assert.match(util, /'Coaching'/)
    assert.match(util, /g\('coaching_programmes', 'read'\)/)
    assert.match(util, /g\('coaching_programmes', 'create'\)/)
    assert.match(util, /g\('coaching_class_attendance', 'update'\)/)
    assert.match(util, /export async function loadCustomPositionRoles/)
    assert.match(util, /export async function loadPositionRoleCatalog/)
    assert.match(util, /export async function createCustomPositionRole/)
    assert.match(util, /position_module_roles/)
    assert.match(util, /youthCatalogKeys\.has\(role\)/)
    assert.match(util, /roleCatalog\.youth/)

    const route = codeOf('apps/web/utils/positional-modules.ts')
    assert.match(route, /'\/youth\/trackers\/coaching': 'campus_coaching'/)
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /key: 'campus_coaching'/)
    assert.match(sections, /to: '\/youth\/trackers\/coaching'/)
  })

  it('exposes add-role admin API and dynamic role catalog save validation', () => {
    const get = codeOf('apps/web/server/api/admin/role-modules.get.ts')
    assert.match(get, /loadPositionRoleCatalog\(event, token\)/)
    assert.match(get, /roles: roleCatalog\[kind\]/)
    const put = codeOf('apps/web/server/api/admin/role-modules.put.ts')
    assert.match(put, /loadPositionRoleCatalog\(event, adminToken\)/)
    assert.match(put, /const roleKeys = new Set\(roleCatalog\[kind\]\.map/)
    const post = codeOf('apps/web/server/api/admin/role-modules/roles.post.ts')
    assert.match(post, /requireArea\(event\)/)
    assert.match(post, /createCustomPositionRole/)
    assert.match(post, /String\(body\?\.scope_kind \?\? 'youth'\)/)

    const page = codeOf('apps/web/pages/admin/role-modules.vue')
    assert.match(page, /Add a \{\{ addRoleHeading \}\} role/)
    assert.match(page, /newRoleLabel/)
    assert.match(page, /\/api\/admin\/role-modules\/roles/)
    assert.match(page, /addScopeRole/)
    assert.match(page, /role\.custom/)
    assert.match(page, /Facilitators/)
  })

  it('lets Youth Officers use and display custom roles', () => {
    const endpointRel = 'apps/web/server/api/youth/officer-roles.get.ts'
    assert.ok(existsSync(path.join(root, endpointRel)))
    const endpoint = codeOf(endpointRel)
    assert.match(endpoint, /loadPositionRoleCatalog/)
    assert.match(endpoint, /catalog\.youth/)
    assert.match(endpoint, /requireCan\(scope, 'youth_officers', 'read'\)/)

    const util = codeOf('apps/web/server/utils/youth-officers.ts')
    assert.match(util, /export async function youthOfficerRoleAllowed/)
    assert.match(util, /YOUTH_OFFICER_SCOPE_ROLES/)
    assert.match(util, /catalog\.youth\.some\(\(entry\) => entry\.custom/)
    assert.match(util, /role: string/)

    const post = codeOf('apps/web/server/api/youth/officers/index.post.ts')
    assert.match(post, /role: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(80\)/)
    assert.match(post, /youthOfficerRoleAllowed\(event, form\.scope_level, form\.role\)/)
    const patch = codeOf('apps/web/server/api/youth/officers/[id].patch.ts')
    assert.match(
      patch,
      /role: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(80\)\.optional\(\)/,
    )
    assert.match(patch, /youthOfficerRoleAllowed\(event, nextScope, nextRole\)/)

    const page = codeOf('apps/web/pages/youth/trackers/officers.vue')
    assert.match(page, /youth-officer-roles/)
    assert.match(page, /customYouthRoles/)
    assert.match(page, /roleLabel\(/)
    assert.match(page, /\.\.\.customYouthRoles\.value\.map/)
  })
})

describe('Academics 5. Coaching and moved coaching sections', () => {
  it('adds Coaching as candidate tab 5 and updates navigation', () => {
    const tabs = codeOf('apps/web/components/YouthTrackerTabs.vue')
    const candidateTabs = tabs.slice(
      tabs.indexOf('const candidateTabs'),
      tabs.indexOf('const higherTabs'),
    )
    assert.match(
      candidateTabs,
      /\{ label: 'Coaching', to: '\/youth\/trackers\/coaching' \}/,
    )
    assert.match(
      candidateTabs,
      /\{ label: 'POCs', to: '\/youth\/trackers\/pocs' \},\s*\{\s*label: 'Coaching'/,
    )
    const hub = codeOf('apps/web/components/YouthHubTabs.vue')
    assert.match(hub, /'\/youth\/trackers\/coaching'/)
    const nav = codeOf('apps/web/utils/navigation.ts')
    assert.match(nav, /to: '\/youth\/trackers\/coaching'/)
    const campusIndex = codeOf('apps/web/pages/campus/index.vue')
    assert.match(campusIndex, /navigateTo\('\/youth\/trackers\/coaching'/)
    for (const rel of [
      'apps/web/pages/campus/attendance.vue',
      'apps/web/pages/campus/progress.vue',
      'apps/web/pages/campus/timetable.vue',
    ]) {
      assert.match(
        codeOf(rel),
        /YouthTrackerTabs active="\/youth\/trackers\/coaching"/,
        rel,
      )
    }
  })

  it('creates /youth/trackers/coaching with all coaching sections', () => {
    const rel = 'apps/web/pages/youth/trackers/coaching.vue'
    assert.ok(existsSync(path.join(root, rel)))
    const page = codeOf(rel)
    assert.match(page, /title="Coaching"/)
    assert.match(page, /YouthTrackerTabs active="\/youth\/trackers\/coaching"/)
    assert.match(page, /\/api\/campus\/programmes/)
    assert.match(page, /\/api\/campus\/facilitators/)
    assert.match(page, /\/api\/campus\/timetable/)
    assert.match(page, /\/api\/campus\/coaching-students/)
    assert.match(page, /\/api\/campus\/attendance/)
    assert.match(page, /\/api\/campus\/progress/)
    for (const heading of [
      'Coaching programmes',
      'Coaching timetable',
      'Coaching class attendance',
      'Coaching assessment tracker',
      'School-leaver candidates',
    ]) {
      if (heading === 'School-leaver candidates') {
        assert.doesNotMatch(page, new RegExp(heading))
      } else {
        assert.match(page, new RegExp(heading), heading)
      }
    }
    assert.match(page, /Add coaching programme/)
    assert.match(page, /Add facilitator/)
    assert.match(page, /Add timetable slot/)
    assert.match(page, /Save subjects/)
  })

  it('leaves School Leavers as the candidate list only', () => {
    const page = codeOf('apps/web/pages/youth/trackers/school-leavers.vue')
    assert.match(page, /title="School Leavers"/)
    assert.match(page, /School-leaver candidates/)
    assert.match(page, /\/api\/youth\/trackers\/school-leavers/)
    assert.match(page, /\/api\/youth\/trackers\/checklists/)
    assert.doesNotMatch(page, /\/api\/campus\//)
    assert.doesNotMatch(page, /Coaching programmes/)
    assert.doesNotMatch(page, /Coaching timetable/)
    assert.doesNotMatch(page, /Add facilitator/)
    assert.doesNotMatch(page, /Add timetable slot/)
    assert.match(page, /ExamResultModal/)
    assert.match(page, /CandidateChecklistModal/)
  })
})
