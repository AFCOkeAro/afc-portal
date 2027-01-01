/**
 * AFC-1476 Dec 2026 batch 15 contract:
 * - Sunday School pool hides anyone already enrolled in any class.
 * - Conference centre address comes from the centre/branch record, not the
 *   coordinator text that used to live in location; profile rows show Address.
 * - Configurable Branch / Zone / Area leadership roles (0238) with acting,
 *   Youth Leader sourced from Youth Officials, and role list management.
 * - Department hierarchy tree view, no-role members and per-department extra
 *   roles (0239).
 * - Telegram Sunday School attendance can assign teacher/assistant.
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

describe('Sunday School enrolment pool excludes every enrolled student', () => {
  it('uses the all-class enrolment helper', () => {
    const pool = codeOf('apps/web/server/api/sunday-school/[id]/pool.get.ts')
    assert.match(pool, /import \{ allEnrolledPersonIds, findSundayClass \}/)
    assert.match(
      pool,
      /const enrolledIds = new Set\(await allEnrolledPersonIds\(event, scope\)\)/,
    )
    assert.match(
      read('apps/web/server/api/sunday-school/[id]/pool.get.ts'),
      /NOT already enrolled in ANY class/,
    )
    const utils = codeOf('apps/web/server/utils/sunday-school.ts')
    assert.match(utils, /export async function allEnrolledPersonIds/)
    assert.match(utils, /filter: \{\}/)
    const page = codeOf('apps/web/pages/sunday-school/[id].vue')
    assert.match(page, /not already enrolled in any class/)
    assert.match(page, /Unenrol a student above to\s+return them to the pool/)
  })
})

describe('Conference centre addresses and linked coordinator roles', () => {
  it('detail API falls back to the branch address and never uses location', () => {
    const src = codeOf('apps/web/server/api/conference-centres/[id].get.ts')
    assert.match(src, /branchAddress/)
    assert.match(src, /storedAddress \?\? branchAddress/)
    assert.match(src, /fields: \['address'\]/)
  })

  it('centre page and churches list do not display location coordinator text as address', () => {
    const page = codeOf('apps/web/pages/conference-centres/[id].vue')
    assert.doesNotMatch(page, /data\.address \?\? data\.location/)
    assert.match(page, /data\.address \|\| 'No address on file'/)
    const churches = codeOf('apps/web/pages/churches/index.vue')
    const conference = churches.slice(
      churches.indexOf('for (const c of confByName.values())'),
    )
    assert.match(conference, /address: c\.address \?\? null/)
    assert.doesNotMatch(conference, /c\.location/)
  })

  it('hierarchy profile carries address separately from notes', () => {
    const profile = codeOf('apps/web/server/utils/hierarchy-profile.ts')
    assert.match(profile, /address: string \| null/)
    assert.match(profile, /'address',\s*\n\s*'location',/)
    assert.match(profile, /address: \(centre\.address as string \| null\) \?\? null/)
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /<th class="px-3 py-2 font-semibold">Address<\/th>/)
    assert.match(view, /\{\{ c\.address \?\? '—' \}\}/)
  })
})

describe('configurable Branch / Zone / Area leadership roles (0238)', () => {
  const migration = read(
    'services/directus/schema/migrations/20261220_0238_leadership_roles.sql',
  )
  const rollback = read(
    'services/directus/schema/migrations/rollback/20261220_0238_leadership_roles.down.sql',
  )

  it('adds sort_order/is_active/acting, grants and policy rows', () => {
    assert.match(migration, /leadership_positions[\s\S]{0,120}sort_order/)
    assert.match(migration, /is_active/)
    assert.match(migration, /leadership_appointments[\s\S]{0,120}acting/)
    assert.match(migration, /GRANT INSERT \(key, name, notes, sort_order, is_active\)/)
    assert.match(
      migration,
      /GRANT INSERT \(person, position, scope_type, branch, zone, area, status,/,
    )
    assert.match(migration, /Area Admin Policy/)
    assert.match(migration, /leadership_positions', act\.action/)
    assert.match(rollback, /DROP COLUMN IF EXISTS acting/)
    assert.match(rollback, /DROP COLUMN IF EXISTS sort_order/)
  })

  it('seeds the requested offices including Youth Leader and Welfare', () => {
    for (const key of [
      'elementary_superintendent',
      'avs_outreach_head',
      'youth_leader',
      'usher',
      'wcs',
      'music',
      'security',
      'sanitation',
      'treasurer',
      'secretary',
    ]) {
      assert.match(migration, new RegExp(`'${key}'`), key)
    }
    assert.match(migration, /WHERE key = 'welfare'/)
  })

  it('ship assignment APIs with scope checks and Youth Officials sync', () => {
    const rolesGet = codeOf('apps/web/server/api/leadership/roles.get.ts')
    assert.match(rolesGet, /requireCan\(scope, 'branches', 'read'\)/)
    assert.match(rolesGet, /requireCan\(scope, 'zones', 'read'\)/)
    assert.match(rolesGet, /requireCan\(scope, 'areas', 'read'\)/)
    assert.match(rolesGet, /loadLeadershipRegistry/)
    const rolesPost = codeOf('apps/web/server/api/leadership/roles.post.ts')
    assert.match(rolesPost, /requireCan\(scope, 'leadership_appointments', 'create'\)/)
    assert.match(rolesPost, /requireCan\(scope, 'leadership_appointments', 'update'\)/)
    assert.match(rolesPost, /resolveLeadershipScope/)
    assert.match(rolesPost, /syncYouthLeaderRole/)
    assert.match(rolesPost, /extra_scopes/)
    assert.match(rolesPost, /YOUTH_LEADER_POSITION_KEY/)
    const helper = codeOf('apps/web/server/utils/leadership-roles.ts')
    assert.match(helper, /YOUTH_LEADER_OFFICER_ROLES = \['youth_leader', 'youth_head'\]/)
    assert.match(helper, /'\/items\/youth_officers'/)
    assert.match(helper, /is_zone_officer === true/)
    assert.match(helper, /acting: appointment\?\.acting === true/)
  })

  it('ships position management APIs and shared schemas', () => {
    const get = codeOf('apps/web/server/api/leadership/positions/index.get.ts')
    const post = codeOf('apps/web/server/api/leadership/positions/index.post.ts')
    const patch = codeOf('apps/web/server/api/leadership/positions/[id].patch.ts')
    assert.match(get, /requireCan\(scope, 'leadership_positions', 'read'\)/)
    assert.match(post, /requireCan\(scope, 'leadership_positions', 'create'\)/)
    assert.match(patch, /requireCan\(scope, 'leadership_positions', 'update'\)/)
    const schema = read('packages/shared/src/schemas/leadership.ts')
    assert.match(
      schema,
      /leadershipScopeTypeSchema = z\.enum\(\['branch', 'zone', 'area'\]\)/,
    )
    assert.match(schema, /leadershipRoleAssignmentSchema/)
    assert.match(schema, /leadershipPositionCreateSchema/)
    const matrix = read('packages/shared/src/role-matrix.ts')
    assert.match(
      matrix,
      /area_admin: \[CRU, 'all'\],[\s\S]{0,400}branch_admin: \[R, 'all'\]/,
    )
    assert.match(matrix, /branch_admin: \[CRU, 'own_branch'\]/)
    assert.match(matrix, /zone_admin: \[CRU, 'own_zone'\]/)
  })

  it('profile shows configurable roles with acting, clear and manage controls', () => {
    const view = codeOf('apps/web/components/HierarchyProfileView.vue')
    assert.match(view, /Leadership roles/)
    assert.match(view, /\/api\/leadership\/roles/)
    assert.match(view, /\/api\/leadership\/positions/)
    assert.match(view, /Syncs to Youth Officials when changed/)
    assert.match(view, /Manage roles/)
    assert.match(view, /Acting in this office/)
    assert.match(view, /Save role/)
    assert.match(view, /clearRole/)
  })
})

describe('department tree, no-role members and custom roles (0239)', () => {
  const migration = read(
    'services/directus/schema/migrations/20261220_0239_department_custom_roles.sql',
  )
  const rollback = read(
    'services/directus/schema/migrations/rollback/20261220_0239_department_custom_roles.down.sql',
  )

  it('adds custom_roles json array and nullable/free-text member role', () => {
    assert.match(
      migration,
      /departments[\s\S]{0,120}custom_roles jsonb NOT NULL DEFAULT '\[\]'::jsonb/,
    )
    assert.match(migration, /people_departments ALTER COLUMN role DROP NOT NULL/)
    assert.match(migration, /CHECK \(role IS NULL OR length\(btrim\(role\)\) > 0\)/)
    assert.match(rollback, /SET role = 'member'/)
    assert.match(rollback, /ADD CONSTRAINT people_departments_role_check/)
  })

  it('validates submitted roles against standard + configured department roles', () => {
    const schema = read('packages/shared/src/schemas/department.ts')
    assert.match(
      schema,
      /role: z\.string\(\)\.trim\(\)\.max\(60\)\.nullable\(\)\.optional\(\)/,
    )
    assert.match(schema, /custom_roles: z\.array\(z\.string\(\)/)
    const helper = read('apps/web/server/utils/department-roles.ts')
    assert.match(helper, /resolveDepartmentMemberRole/)
    assert.match(helper, /normalizeCustomRoles/)
    assert.match(helper, /unknown_role/)
    const members = codeOf('apps/web/server/api/departments/[id]/members.post.ts')
    assert.match(
      members,
      /resolveDepartmentMemberRole\(\s*parsed\.data\.role,\s*department\.custom_roles,\s*positionRoles\[roleKind\]\.map/,
    )
    const patch = codeOf('apps/web/server/api/departments/[id].patch.ts')
    assert.match(patch, /patch\.custom_roles = nextCustomRoles/)
    assert.match(patch, /role_in_use/)
  })

  it('departments list offers a hierarchy tree view', () => {
    const page = codeOf('apps/web/pages/departments/index.vue')
    assert.match(page, /viewMode = ref<'table' \| 'tree'>/)
    assert.match(page, /Department hierarchy tree/)
    assert.match(page, /departmentLevelRank/)
    assert.match(page, /const treeRoots = computed/)
    assert.match(page, /entry\.depth \* 24/)
    assert.match(page, /label="Tree"/)
  })

  it('department detail manages custom roles and no-role members', () => {
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /label: 'No role', value: NO_ROLE_VALUE/)
    assert.match(page, /Department roles/)
    assert.match(page, /addCustomRole/)
    assert.match(page, /removeCustomRole/)
    assert.match(page, /:model-value="member\.role \?\? NO_ROLE_VALUE"/)
    assert.match(page, /member\.role \|\| 'No role'/)
    assert.match(page, /custom_roles: \[\.\.\.existing, name\]/)
  })
})

describe('Telegram Sunday School teacher assignment', () => {
  it('mini GET returns eligible teachers and current teacher person ids', () => {
    const src = codeOf('apps/web/server/api/telegram/mini/sunday-school.get.ts')
    assert.match(src, /isTeachingWorker/)
    assert.match(src, /const teachers =/)
    assert.match(src, /teacher_person: register\?\.teacher_person \?\? null/)
    assert.match(
      src,
      /teacher_assistant_person: register\?\.teacher_assistant_person \?\? null/,
    )
    assert.match(src, /return \{ data: \{ branch, date, classes: result, teachers \} \}/)
  })

  it('mini POST validates and saves teacher/assistant on create and update', () => {
    const src = codeOf('apps/web/server/api/telegram/mini/sunday-school.post.ts')
    assert.match(
      src,
      /teacher_person: z\.string\(\)\.uuid\(\)\.nullable\(\)\.optional\(\)/,
    )
    assert.match(
      src,
      /teacher_assistant_person: z\.string\(\)\.uuid\(\)\.nullable\(\)\.optional\(\)/,
    )
    assert.match(src, /const checkTeacher = async/)
    assert.match(src, /not_teaching_worker/)
    assert.match(src, /teacher_branch_mismatch/)
    assert.match(
      src,
      /teacher_person: teacherPerson,\s*\n\s*teacher_assistant_person: assistantPerson,/,
    )
    assert.match(src, /registerPatch\.teacher_person = teacherPerson/)
    assert.match(src, /registerPatch\.teacher_assistant_person = assistantPerson/)
  })

  it('Telegram mini app lets the marker choose teacher and assistant', () => {
    const page = codeOf('apps/web/pages/telegram/app.vue')
    assert.match(page, /const ssTeachers = ref/)
    assert.match(page, /const ssTeacherId = ref/)
    assert.match(page, /const ssAssistantId = ref/)
    assert.match(page, /teacher_person: ssTeacherId\.value \|\| null/)
    assert.match(page, /teacher_assistant_person: ssAssistantId\.value \|\| null/)
    assert.match(page, /Teacher for this Sunday/)
    assert.match(page, /Assistant teacher/)
    assert.match(page, /v-model="ssTeacherId"/)
    assert.match(page, /v-model="ssAssistantId"/)
  })
})
