/**
 * AFC-1427 — admin privilege-escalation chain, closed.
 *
 * The 2026-12-08 security review found a full chain an area admin could walk
 * from `requireArea` to super admin:
 *
 *   1. POST /api/admin/roles/:id/permissions granted a CUSTOM role any known
 *      collection — including `directus_users` (the `users` key and the raw
 *      Directus name both resolved to it) — with `fields: ['*']` and an
 *      OPTIONAL row filter. `directus_users:read` unfiltered was an
 *      unrestricted read of every staff account; `directus_users:update`
 *      unfiltered was the escalation primitive.
 *   2. PATCH /api/admin/users/:id assigned ANY non-super_admin role name to
 *      ANY target with NO self-edit, outranking, or scope check — so the
 *      admin assigned the minted role to their own account.
 *   3. With the new Directus policy, the admin rewrote any user's `role` to
 *      the Administrator system role. Super admin, bypassing the AFC-1077
 *      one-way door entirely.
 *
 * These routes run behind Nitro (defineEventHandler + runtime config), so
 * this suite pins the WIRING that breaks every link of the chain at the
 * source level, in the same style the repo uses where a Nitro runtime is
 * not available (see public-registration-hardening.contract.mjs, whose own
 * header concedes the runtime half belongs to QA re-validation).
 *
 * Run: node --test tests/web/role-grant-escalation-1427.contract.mjs
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const grant = read('apps/web/server/api/admin/roles/[id]/permissions.post.ts')
const userPatch = read('apps/web/server/api/admin/users/[id].patch.ts')
const userPost = read('apps/web/server/api/admin/users/index.post.ts')

describe('AFC-1427 link 1: no system-collection grants on custom roles', () => {
  it('denies every directus_* grant on the custom-role path with a 403', () => {
    assert.match(
      grant,
      /startsWith\('directus_'\)[\s\S]{0,400}system_collection_forbidden/,
      'the denylist throws system_collection_forbidden for directus_* collections',
    )
    assert.match(grant, /statusCode: 403/)
  })

  it('normalizes the `users` key before the denylist, so the portal name cannot walk past it', () => {
    assert.match(grant, /collection === 'users' \? 'directus_users' : collection/)
    assert.match(grant, /storedCollection = normalizedCollection/)
  })

  it('no longer keeps a wide-open users:read escape hatch (selfRead)', () => {
    assert.doesNotMatch(grant, /const selfRead/, 'the selfRead special case is gone')
  })

  it('documents the escalation chain it closes', () => {
    assert.match(grant, /AFC-1427/)
    assert.match(grant, /privilege-escalation chain/)
  })
})

describe('AFC-1427 link 2: target discipline on user assignment', () => {
  it('PATCH refuses self-edits unless the actor is a super admin', () => {
    assert.match(userPatch, /self_edit_forbidden/)
    assert.match(
      userPatch,
      /target\.data\.id === actor\.id && actor\.staffRole !== 'super_admin'/,
    )
  })

  it('PATCH refuses super_admin and fellow area_admin targets (demotion included)', () => {
    assert.match(
      userPatch,
      /target\.data\.staff_role === 'super_admin' \|\|[\s\S]{0,120}?target\.data\.staff_role === 'area_admin'/,
    )
    assert.match(userPatch, /managed by a super admin/)
  })

  it('PATCH and POST both require a super admin to mint an area_admin peer', () => {
    for (const [name, src] of [
      ['PATCH', userPatch],
      ['POST', userPost],
    ]) {
      assert.match(
        src,
        /staffRole === 'area_admin'/,
        `${name} checks the area_admin mint`,
      )
      assert.match(
        src,
        /Area admins are minted by a super admin/,
        `${name} names the rule`,
      )
    }
  })

  it('PATCH reads the target user before writing it', () => {
    const readIdx = userPatch.indexOf('`/users/${id}`')
    const writeIdx = userPatch.indexOf(
      "`/users/${id}`, {\n    accessToken: adminToken,\n    method: 'PATCH'",
    )
    assert.ok(readIdx > -1, 'target lookup exists')
    assert.ok(writeIdx > -1, 'target write exists')
    assert.ok(readIdx < writeIdx, 'the target is READ before it is written')
  })
})

describe('AFC-1427 link 2b: scope containment on coverage links', () => {
  it('PATCH validates the branch area against the actor area before assigning', () => {
    assert.match(userPatch, /`\/items\/branches\/\$\{branch\}`/)
    assert.match(userPatch, /That branch is outside your area/)
    assert.match(userPatch, /out_of_scope/)
  })

  it('PATCH validates the zone area too', () => {
    assert.match(userPatch, /`\/items\/zones\/\$\{zone\}`/)
    assert.match(userPatch, /That zone is outside your area/)
  })

  it('PATCH refuses an explicit area link to another area', () => {
    assert.match(userPatch, /You can only assign users inside your own area/)
  })

  it('POST containment mirrors PATCH on the resolved coverage', () => {
    assert.match(userPost, /You can only create users inside your own area/)
    assert.match(userPost, /out_of_scope/)
    // The containment block runs after coverage resolution, before the invite.
    const containment = userPost.indexOf('scope containment')
    const invite = userPost.indexOf('await sendAccountSetupLink')
    assert.ok(containment > -1 && invite > -1)
    assert.ok(containment < invite, 'coverage is checked BEFORE the invite is sent')
  })

  it('super admins keep fleet-wide reach; area admins without an area link fail closed', () => {
    assert.match(userPatch, /actor\.staffRole !== 'super_admin'/)
    assert.match(userPatch, /Your account has no area link/)
  })
})
