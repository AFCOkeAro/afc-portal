/**
 * Batch 75 contract — people/departments/welfare celebration fixes:
 * - Pastors double as leaders for Minister/Pastor at branch, zone and area.
 * - Tree view collapsible by default, zone leadership + branch rollups.
 * - Department members have active/inactive control; area linking offers a
 *   lower-level department dropdown.
 * - Pastors belong to one area-level department (one area Pastor per branch).
 * - Area leaders reflect into their branch/zone (Abiodun Akande).
 * - New birth celebration type.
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
    .replace(/\/\/.*/g, '')
const sqlOf = (rel) =>
  codeOf(rel)
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n')

const MIGRATION = 'services/directus/schema/migrations/20261223_0268_department_leadership_reconcile.sql'
const DOWN = 'services/directus/schema/migrations/rollback/20261223_0268_department_leadership_reconcile.down.sql'
const CELEB_MIGRATION = 'services/directus/schema/migrations/20261223_0269_celebrations_new_birth.sql'
const CELEB_DOWN = 'services/directus/schema/migrations/rollback/20261223_0269_celebrations_new_birth.down.sql'

describe('batch 75 — department leadership reconciliation (0268)', () => {
  it('ships forward + rollback migration files', () => {
    assert.ok(existsSync(path.join(root, MIGRATION)))
    assert.ok(existsSync(path.join(root, DOWN)))
  })

  it('makes branch pastors leader of Minister units at branch/zone/area', () => {
    const src = sqlOf(MIGRATION)
    assert.match(src, /d\.code LIKE 'MINISTERS-%'/)
    assert.match(src, /b\.pastor/)
    assert.match(src, /leader_person = r\.pastor/)
    assert.match(src, /z\.leader/)
    assert.match(src, /a\.overseer/)
    assert.match(src, /code IN \('MINISTERS', 'PASTORS'\)/)
  })

  it('keeps one area Pastor per branch and reconciles branch totals to area sums', () => {
    const src = sqlOf(MIGRATION)
    assert.match(src, /d\.code = 'PASTORS'/)
    assert.match(src, /branch_pastor|b\.pastor = pd\.people/)
    assert.match(src, /d0\.code IN/)
    assert.match(src, /ALTAR_WORKERS/)
    assert.match(src, /ON CONFLICT \(people, departments\) DO UPDATE/)
  })

  it('reflects area leaders into their home branch and stamps area membership denorm', () => {
    const src = sqlOf(MIGRATION)
    assert.match(src, /home_branch_id/)
    assert.match(src, /d2\.parent_department = r\.dept_id/)
    assert.match(src, /people_departments[\s\S]*SET branch = b\.id, zone = b\.zone/)
  })

  it('sync code follows pastor/zone/area leader changes', () => {
    const util = codeOf('apps/web/server/utils/ministry-leader-sync.ts')
    assert.match(util, /syncPastorMinistryLeader/)
    assert.match(util, /MINISTERS/)
    assert.match(util, /PASTORS/)
    for (const route of [
      'apps/web/server/api/branches/[id].patch.ts',
      'apps/web/server/api/zones/[id].patch.ts',
      'apps/web/server/api/areas/[id].patch.ts',
    ]) {
      assert.match(codeOf(route), /syncPastorMinistryLeader/)
    }
  })

  it('department list resolves pastor leader fallback and zone/area leadership', () => {
    const api = codeOf('apps/web/server/api/departments/index.get.ts')
    assert.match(api, /zone_leader_name/)
    assert.match(api, /area_leader_name/)
    assert.match(api, /isPastorMinistry/)
    const detail = codeOf('apps/web/server/api/departments/[id].get.ts')
    assert.match(detail, /isPastorMinistry/)
    assert.match(detail, /zone_leader_name/)
  })
})

describe('batch 75 — department tree, members, lower-level dropdown and pastors', () => {
  it('tree is collapsible by default and shows zone leadership', () => {
    const page = codeOf('apps/web/pages/departments/index.vue')
    assert.match(page, /expandedTreeIds = ref<Record<string, boolean>>\(\{\}\)/)
    assert.match(page, /toggleTreeNode/)
    assert.match(page, /Zone leader:/)
    assert.match(page, /aria-expanded/)
    assert.match(page, /across branches/)
    assert.match(page, /visibleTreeRows/)
  })

  it('detail page offers lower-level department dropdown and member active/inactive toggle', () => {
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /lowerDepartmentOptions/)
    assert.match(page, /Open a lower-level department/)
    assert.match(page, /setMemberActive/)
    assert.match(page, /Set \$\{member\.display_name\} inactive|Set .* inactive/)
    assert.match(page, /Inactive members/)
    assert.match(page, /member_status/)
    assert.match(page, /lower_department/)
    assert.match(page, /Zone leader:/)
  })

  it('detail API returns inactive members and member_status', () => {
    const api = codeOf('apps/web/server/api/departments/[id].get.ts')
    assert.match(api, /member_status/)
    assert.doesNotMatch(api, /filter: \{\s*_and: \[\{ departments: \{ _eq: id \} \}, \{ status: \{ _eq: 'active' \} \} \],\s*\}/)
    const page = codeOf('apps/web/pages/departments/[id].vue')
    assert.match(page, /activeMembers/)
    assert.match(page, /inactiveMembers/)
  })

  it('member link enforces pastor area-level rules and lower-level placement', () => {
    const schema = codeOf('packages/shared/src/schemas/department.ts')
    assert.match(schema, /lower_department/)
    const route = codeOf('apps/web/server/api/departments/[id]/members.post.ts')
    assert.match(route, /pastor_one_per_branch/)
    assert.match(route, /pastor_one_area_department/)
    assert.match(route, /lower_department_invalid/)
    assert.match(route, /ensureDepartmentMember/)
  })
})

describe('batch 75 — New birth celebration type', () => {
  it('shared types, UI labels and migration include new_birth', () => {
    assert.match(codeOf('packages/shared/src/schemas/youth.ts'), /'new_birth'/)
    assert.match(codeOf('apps/web/components/CelebrationFormModal.vue'), /new_birth: 'New birth'/)
    assert.match(codeOf('apps/web/pages/celebrations/index.vue'), /New birth/)
    assert.match(sqlOf(CELEB_MIGRATION), /new_birth/)
    assert.match(sqlOf(CELEB_DOWN), /refusing to roll back new_birth/)
  })
})
