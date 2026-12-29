/**
 * AFC-1476 Dec 2026 batch 16 contract:
 * - Bible Study Centre leaders can be edited; register-note matching is
 *   zone-wide (not parent-branch-only).
 * - Conference centre leaders/details are editable from the centre page.
 * - Same person can be assigned to a role at branch/zone/area in one action;
 *   primary and configured role modals show related parent-scope checkboxes.
 * - Church leadership's Youth Leader choice syncs the Youth Officials register
 *   (including borrowing a branch officer as parent-zone officer through
 *   is_zone_officer); no pre-existing Youth Official is required.
 * - Person profiles show all linked leadership roles (branch/zone/area,
 *   configured roles, BSC, conference centres) with links and acting badges.
 * - Leadership roles stay linked to matching departments (AVS/Outreach Head
 *   -> AVS department; department leader edits sync back).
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

describe('Bible Study Centre leader editing and address display', () => {
  it('ships a scoped PATCH route for the BSC leader/address', () => {
    const route = codeOf('apps/web/server/api/bscs/[id].patch.ts')
    assert.match(route, /requireCan\(scope, 'bible_study_centres', 'update'\)/)
    assert.match(route, /bscPatchSchema/)
    assert.match(route, /parent_branch: \{ _in: scope\.branchIds \}/)
    assert.match(route, /patch\.leader = form\.leader/)
    assert.match(route, /leader_zone_mismatch/)
    assert.match(route, /centreZone !== personZone/)
    assert.match(route, /fields: \['id', 'parent_branch', 'zone'\]/)
  })

  it('BSC page lets update holders change the leader and never shows property type as address', () => {
    const page = codeOf('apps/web/pages/bscs/[id].vue')
    assert.match(page, /permissions\.can\(COLLECTIONS\.bibleStudyCentres, 'update'\)/)
    assert.match(page, /label="Edit leader"/)
    assert.match(page, /api\.patch\(`\/api\/bscs\/\$\{id\}`/)
    assert.match(page, /The leader may belong to any branch in the zone/)
    assert.match(page, /data\.address \|\| 'No address on file'/)
    assert.doesNotMatch(page, /data\.address \?\? data\.location/)
  })
})

describe('Conference centre leader/details editing', () => {
  it('ships a scoped PATCH route with coordinator person validation', () => {
    const route = codeOf('apps/web/server/api/conference-centres/[id].patch.ts')
    assert.match(route, /requireCan\(scope, 'conference_centres', 'update'\)/)
    assert.match(route, /conferenceCentrePatchSchema/)
    assert.match(route, /patch\.leader = form\.leader/)
    assert.match(route, /patch\.avs_coordinator = form\.avs_coordinator/)
    assert.match(
      route,
      /patch\.elementary_superintendent = form\.elementary_superintendent/,
    )
    assert.match(route, /findScopedItem\(event, scope, 'people', personId/)
  })

  it('centre page offers an edit modal for the three leaders and details', () => {
    const page = codeOf('apps/web/pages/conference-centres/[id].vue')
    assert.match(page, /permissions\.can\(COLLECTIONS\.conferenceCentres, 'update'\)/)
    assert.match(page, /label="Edit leaders \/ details"/)
    assert.match(page, /title="Edit conference centre leaders"/)
    assert.match(page, /v-model="editLeader"/)
    assert.match(page, /v-model="editAvs"/)
    assert.match(page, /v-model="editElem"/)
    assert.match(page, /api\.patch\(`\/api\/conference-centres\/\$\{id\}`/)
    const schema = read('packages/shared/src/schemas/leadership.ts')
    assert.match(schema, /conferenceCentrePatchSchema/)
    assert.match(schema, /bscPatchSchema/)
  })
})

describe('one-action multi-level leadership assignment', () => {
  it('assignment schema and route accept extra_scopes and apply each target', () => {
    const schema = read('packages/shared/src/schemas/leadership.ts')
    assert.match(schema, /extra_scopes: z\s*\n\s*\.array/)
    const post = codeOf('apps/web/server/api/leadership/roles.post.ts')
    assert.match(post, /for \(const extra of form\.extra_scopes \?\? \[\]\)/)
    assert.match(post, /const targets: Array/)
    assert.match(post, /for \(const target of targets\)/)
    assert.match(post, /resolveLeadershipScope\(/)
    assert.match(post, /assignments\.push/)
  })

  it('registry returns related parent scopes for branch and zone', () => {
    const helper = codeOf('apps/web/server/utils/leadership-roles.ts')
    assert.match(helper, /related_scopes: RelatedLeadershipScope\[\]/)
    assert.match(helper, /scope_type: 'zone'/)
    assert.match(helper, /scope_type: 'area'/)
    assert.match(helper, /related_scopes: placement\.related_scopes/)
  })

  it('profile modals offer checkboxes to apply primary and configured roles at parent scopes', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /leaderExtraScopes = ref<string\[\]>\(\[\]\)/)
    assert.match(view, /roleExtraScopes = ref<string\[\]>\(\[\]\)/)
    assert.match(view, /Also apply this person at related levels/)
    assert.match(view, /Also assign this role at related levels/)
    assert.match(view, /Also Zonal Pastor at/)
    assert.match(view, /Also Area Overseer at/)
    assert.match(view, /extra_scopes: roleExtraScopes\.value/)
    assert.match(view, /\/api\/zones\/\$\{scopeId\}/)
    assert.match(view, /\/api\/areas\/\$\{scopeId\}/)
  })
})

describe('Youth Leader syncs to Youth Officials in both directions of scope', () => {
  it('candidates include branch officers doubling as zone officers', () => {
    const helper = codeOf('apps/web/server/utils/leadership-roles.ts')
    assert.match(helper, /row\.scope_level === 'branch'/)
    assert.match(helper, /row\.is_zone_officer === true/)
    assert.match(helper, /is_zone_officer: row\.is_zone_officer === true/)
  })

  it('leadership sync writes/activates the youth_officers youth_leader row', () => {
    const sync = codeOf('apps/web/server/utils/leadership-sync.ts')
    assert.match(sync, /export async function syncYouthLeaderRole/)
    assert.match(sync, /'\/items\/youth_officers'/)
    assert.match(sync, /role: 'youth_leader'/)
    assert.match(sync, /Synced from church leadership role/)
    assert.match(sync, /is_zone_officer: true/)
    assert.match(sync, /status: 'inactive'/)
    assert.match(sync, /const branchDouble = rows\.find/)
    assert.match(sync, /const existing = rows\.find/)
    const post = codeOf('apps/web/server/api/leadership/roles.post.ts')
    assert.match(post, /position\.key === YOUTH_LEADER_POSITION_KEY/)
    assert.match(
      post,
      /await syncYouthLeaderRole\(event, scope, placement, personId, acting\)/,
    )
    assert.doesNotMatch(post, /assertYouthLeaderCandidate/)
  })

  it('profile no longer blocks on missing Youth Official and allows free person search', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.doesNotMatch(view, /No active Youth Leader in Youth Officials/)
    assert.match(view, /current Youth Officials listed first/)
    assert.match(view, /server-search/)
    assert.match(view, /Syncs to Youth Officials when changed/)
    assert.match(view, /Youth Leader changes update Youth Officials/)
  })
})

describe('person profile leadership section shows all linked roles', () => {
  it('people detail API returns scoped leadership_roles', () => {
    const route = codeOf('apps/web/server/api/people/[id].get.ts')
    assert.match(route, /loadPersonLeadershipRoles/)
    assert.match(route, /leadership_roles: leadershipRoles/)
    const helper = codeOf('apps/web/server/utils/person-leadership.ts')
    assert.match(helper, /'\/items\/branches'/)
    assert.match(helper, /'\/items\/zones'/)
    assert.match(helper, /'\/items\/areas'/)
    assert.match(helper, /'\/items\/leadership_appointments'/)
    assert.match(helper, /'\/items\/bible_study_centres'/)
    assert.match(helper, /'\/items\/conference_centres'/)
    assert.match(helper, /Conference AVS Coordinator/)
    assert.match(helper, /Conference Elementary Superintendent/)
  })

  it('person page renders church leadership links and department roles with acting badges', () => {
    const page = codeOf('apps/web/pages/people/[id].vue')
    assert.match(
      page,
      /const leadershipRoles = computed\(\(\) => person\.value\?\.leadership_roles \?\? \[\]\)/,
    )
    assert.match(page, /Church leadership/)
    assert.match(page, /Department roles/)
    assert.match(page, /v-for="role in leadershipRoles"/)
    assert.match(page, /:to="role\.href"/)
    assert.match(page, /v-if="role\.acting"/)
    assert.match(page, /groupedDepartments/)
    assert.match(page, /group\.roleLabel/)
    const types = read('apps/web/types/portal.ts')
    assert.match(types, /export interface PersonLeadershipRole/)
    assert.match(types, /leadership_roles\?: PersonLeadershipRole\[\]/)
  })
})

describe('leadership roles stay linked to matching departments', () => {
  it('maps roles to departments and syncs both ways', () => {
    const sync = codeOf('apps/web/server/utils/leadership-sync.ts')
    assert.match(sync, /avs_outreach_head/)
    assert.match(sync, /export async function syncDepartmentsForLeadershipRole/)
    assert.match(sync, /export async function syncLeadershipFromDepartment/)
    assert.match(sync, /leader_person: personId/)
    assert.match(sync, /role: 'leader'/)
    const rolesPost = codeOf('apps/web/server/api/leadership/roles.post.ts')
    assert.match(rolesPost, /syncDepartmentsForLeadershipRole/)
    const deptLeader = codeOf('apps/web/server/utils/department-leader.ts')
    assert.match(deptLeader, /syncLeadershipFromDepartment/)
    const deptCreate = codeOf('apps/web/server/api/departments/index.post.ts')
    assert.match(deptCreate, /syncLeadershipFromDepartment/)
  })

  it('leadership registry exposes linked departments and UI shows them', () => {
    const helper = codeOf('apps/web/server/utils/leadership-roles.ts')
    assert.match(helper, /linked_departments: Array<\{ id: string; name: string \}>/)
    assert.match(helper, /departmentMatcherForPosition\(position\.key\)/)
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /Linked department:/)
    assert.match(view, /role\.linked_departments/)
  })
})
