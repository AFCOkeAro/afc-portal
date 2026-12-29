/**
 * Batch 63 contract — church role profiles (first approved template set).
 *
 * Run: node --test tests/web/role-profiles.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '')
const exists = (rel) => existsSync(path.join(root, rel))

describe('batch 63: church role profile templates', () => {
  it('defines the first approved templates and exports them', () => {
    const src = codeOf('packages/shared/src/role-profiles.ts')
    for (const label of [
      'Branch Pastor',
      'Branch Secretary',
      'Treasurer / Financial Secretary',
      'Usher Leader',
      'Sunday School Superintendent',
      'Youth Leader / Officer',
      'Welfare Officer',
      'Outreach / AVS Secretary',
      'Department Head',
      'Group Leader',
      'Event Organiser',
    ]) {
      assert.match(
        src,
        new RegExp(label.replace(/[/]/g, '\\/')),
        `${label} template exists`,
      )
    }
    assert.match(src, /ROLE_PROFILE_TEMPLATES/)
    assert.match(src, /ROLE_PROFILE_KIND_LABELS/)
    assert.match(
      codeOf('packages/shared/src/index.ts'),
      /export \* from '\.\/role-profiles'/,
    )
  })

  it('structural templates route to their owning registers; custom roles carry grants', () => {
    const src = codeOf('packages/shared/src/role-profiles.ts')
    assert.match(src, /assign_href: '\/churches'/)
    assert.match(src, /assign_href: '\/youth\/trackers\/officers'/)
    assert.match(src, /assign_href: '\/departments'/)
    assert.match(src, /assign_href: '\/events'/)
    assert.match(src, /role_name: 'profile_branch_secretary'/)
    assert.match(src, /role_name: 'profile_treasurer'/)
    assert.match(src, /role_name: 'profile_usher_leader'/)
    assert.match(src, /role_name: 'profile_sunday_school_superintendent'/)
    assert.match(src, /role_name: 'profile_welfare_officer'/)
    assert.match(src, /role_name: 'profile_outreach_secretary'/)
    assert.match(src, /outreach_locations/)
    assert.match(src, /event_drive|Event Drive/)
    assert.match(src, /actions: \['read', 'create', 'update'\]/)
  })

  it('server ensures a custom role/policy with bootstrap + scoped grants', () => {
    const src = codeOf('apps/web/server/utils/role-profiles.ts')
    assert.match(src, /export async function ensureRoleProfileRole/)
    assert.match(src, /directus_users:read/)
    assert.match(src, /USER_BOOTSTRAP_FIELDS/)
    assert.match(src, /\/policies/)
    assert.match(src, /\/access/)
    assert.match(src, /collection, action, fields: \['\*'\]/)
    assert.match(src, /forgetRoleGrantCaches/)
  })

  it('holders come from existing registers and custom role assignments', () => {
    const src = codeOf('apps/web/server/utils/role-profiles.ts')
    assert.match(src, /export async function loadRoleProfiles/)
    assert.match(src, /user\.staff_role === template\.role_name/)
    assert.match(src, /\/items\/branches/)
    assert.match(src, /\/items\/youth_officers/)
    assert.match(src, /\/items\/departments/)
    assert.match(src, /\/items\/event_collaborators/)
    assert.match(src, /coverageAllowsUser/)
  })
})

describe('batch 63: role profile APIs enforce scope and audit', () => {
  it('GET catalog is access-viewer gated', () => {
    const file = 'apps/web/server/api/admin/role-profiles.get.ts'
    assert.ok(exists(file))
    const src = codeOf(file)
    assert.match(src, /requireAccessViewer/)
    assert.match(src, /loadRoleProfiles/)
  })

  it('assign is area-only, refuses structural templates, sets coverage and logs audit', () => {
    const file = 'apps/web/server/api/admin/role-profiles/assign.post.ts'
    assert.ok(exists(file))
    const src = codeOf(file)
    assert.match(src, /requireArea/)
    assert.match(src, /template\.kind !== 'custom_role'/)
    assert.match(src, /assertCanManagePermissionTarget/)
    assert.match(src, /coverageAllowsAssignment/)
    assert.match(src, /ensureRoleProfileRole/)
    assert.match(src, /staff_roles: nextRoles/)
    assert.match(src, /role_profile_assigned/)
    assert.match(src, /recordPermissionAudit/)
    assert.match(src, /Set branch or zone coverage/)
  })

  it('unassign removes the template role and logs audit', () => {
    const file = 'apps/web/server/api/admin/role-profiles/unassign.post.ts'
    assert.ok(exists(file))
    const src = codeOf(file)
    assert.match(src, /requireArea/)
    assert.match(src, /assertCanManagePermissionTarget/)
    assert.match(src, /role !== roleName/)
    assert.match(src, /role_profile_unassigned/)
    assert.match(src, /resolveDirectusRoleId/)
  })

  it('admin UI exposes Role profiles tab with assign/remove and holder views', () => {
    const roles = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(roles, /RoleProfilesAdmin/)
    assert.match(roles, /id: 'profiles', label: 'Role profiles'/)
    const component = codeOf('apps/web/components/RoleProfilesAdmin.vue')
    assert.match(component, /\/api\/admin\/role-profiles/)
    assert.match(component, /\/api\/admin\/role-profiles\/assign/)
    assert.match(component, /\/api\/admin\/role-profiles\/unassign/)
    assert.match(component, /Ensure role & assign/)
    assert.match(component, /Holders/)
    assert.match(component, /assign_label/)
    assert.match(component, /role_ready/)
  })
})
