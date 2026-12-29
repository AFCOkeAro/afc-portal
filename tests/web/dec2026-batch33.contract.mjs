/**
 * AFC-1476 Dec 2026 batch 33 contract:
 * - Public portal service roles (Public Reader, portal-public,
 *   registration_writer) never resolve as custom portal/Telegram staff roles.
 * - No Access / member accounts do not inherit public-only matrix grants,
 *   so tasks, announcements, celebrations, marriage, events and registrations
 *   do not appear on the web portal or Telegram mini app.
 * - Telegram profile access requires a real staff/leader grant and feedback
 *   requires event_feedback:create; a member-only linked chat gets no sections
 *   except an assigned event badge scanner.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { register } from 'node:module'

register(
  pathToFileURL(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'whatsapp-transport-resolve-hook.mjs',
    ),
  ),
)

const { grantsForRole } = await import('../../packages/shared/src/role-matrix.ts')
const { canonicalPortalRoles, isProtectedRole, isPublicServiceRole } =
  await import('../../apps/web/server/utils/custom-grants.ts')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')
const codeOf = (rel) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*\n?/g, '')

describe('public portal service roles never grant portal or Telegram access', () => {
  it('identifies and protects Public Reader, portal-public and registration_writer', () => {
    for (const name of ['Public Reader', 'portal-public', 'registration_writer']) {
      assert.equal(isPublicServiceRole(name), true, name)
      assert.equal(isProtectedRole(name), true, name)
    }
    assert.equal(isPublicServiceRole('Ushers'), false)
    assert.equal(isProtectedRole('Ushers'), false)
    const grants = codeOf('apps/web/server/utils/custom-grants.ts')
    assert.match(grants, /PUBLIC_SERVICE_DIRECTUS_ROLES/)
    assert.match(grants, /if \(isProtectedRole\(staffRole\)\) return \[\]/)
  })

  it('canonicalises built-in display names and collapses public roles to none', () => {
    assert.deepEqual(canonicalPortalRoles(['Registration Desk']), ['registration_desk'])
    assert.deepEqual(canonicalPortalRoles(['Public Reader']), ['none'])
    assert.deepEqual(canonicalPortalRoles(['portal-public']), ['none'])
    assert.deepEqual(canonicalPortalRoles(['Public Reader', 'none']), ['none'])
    assert.deepEqual(canonicalPortalRoles(['Public Reader', 'registration_desk']), [
      'registration_desk',
    ])
    assert.deepEqual(canonicalPortalRoles(['Ushers']), ['Ushers'])
    assert.deepEqual(canonicalPortalRoles(['No Access']), ['none'])
  })

  it('portal can() ignores public_only and allowlisted_fields matrix grants', () => {
    const portal = codeOf('apps/web/server/utils/portal.ts')
    assert.match(portal, /function isPortalCapabilityGrant\(grant: Grant\)/)
    assert.match(
      portal,
      /grant\.scope !== 'public_only' && grant\.scope !== 'allowlisted_fields'/,
    )
    assert.match(portal, /\.filter\(isPortalCapabilityGrant\)\s*\n?\s*\.some/)
    // The matrix row remains documented as public-only.
    const noneGrants = grantsForRole('none')
    assert.ok(
      noneGrants.some(
        (grant) =>
          grant.collection === 'events' &&
          grant.action === 'read' &&
          grant.scope === 'public_only',
      ),
    )
    assert.ok(noneGrants.some((grant) => grant.scope === 'allowlisted_fields'))
  })
})

describe('Telegram mini app denies member/no-access accounts', () => {
  it('canonicalises roles and requires real grants for profile and feedback', () => {
    const access = codeOf('apps/web/server/utils/telegram-mini-access.ts')
    assert.match(access, /const roles = canonicalPortalRoles\(rawRoles\.map\(String\)\)/)
    assert.match(access, /const memberOnlyAccount = isMemberOnlyStaffRoles/)
    assert.match(
      access,
      /const canSubmitFeedback =\s*\n?\s*Boolean\(recipient\.personId \|\| recipient\.userId\) &&\s*\n?\s*canSection\(scope, 'events'\) &&\s*\n?\s*can\(scope, 'event_feedback', 'create'\)/,
    )
    assert.match(access, /const hasProfileGrant =/)
    assert.match(access, /positionalPastorFallback \|\|/)
    assert.match(access, /!memberOnlyAccount &&/)
    assert.match(access, /can\(scope, 'people', 'read'\)/)
    assert.match(access, /const canAccessProfile = canViewProfile && hasProfileGrant/)
    assert.match(access, /canViewProfile: canAccessProfile,/)
    assert.match(
      access,
      /canViewAttendanceOverview = canSubmitAttendance \|\| canAccessProfile/,
    )
  })

  it('builds no staff menu sections for member-only accounts except badge scanner', () => {
    const sections = codeOf('apps/web/server/utils/telegram-mini-sections.ts')
    assert.match(sections, /const memberOnlyAccount =/)
    assert.match(sections, /section\.key !== 'registration'/)
    assert.match(sections, /if \(memberOnlyAccount\) return sections/)
  })

  it('portal session bridge cannot turn a public role into a staff session', () => {
    const bridge = codeOf('apps/web/server/utils/telegram-portal-session.ts')
    assert.match(bridge, /canonicalPortalRoles/)
    assert.match(bridge, /const staffRoles = canonicalPortalRoles\(/)
    assert.match(
      bridge,
      /const primaryRole = staffRoles\[0\] \?\? primaryStaffRole\(staffRoles\)/,
    )
    const login = codeOf('apps/web/server/api/auth/login.post.ts')
    assert.match(login, /canonicalPortalRoles\(/)
    assert.match(
      login,
      /const primaryRole = staffRoles\[0\] \?\? primaryStaffRole\(staffRoles\)/,
    )
  })
})

describe('admin can no longer assign server-only public roles', () => {
  it('hides public service roles from assignment selects', () => {
    const rolesApi = codeOf('apps/web/server/api/admin/roles/index.get.ts')
    assert.match(rolesApi, /isPublicServiceRole/)
    assert.match(rolesApi, /assignable: !isPublicServiceRole\(role\.name\)/)
    const page = codeOf('apps/web/pages/admin/roles.vue')
    assert.match(page, /assignable\?: boolean/)
    assert.match(page, /if \(role\.assignable === false\) return false/)
  })

  it('rejects public service roles on user create and patch', () => {
    const create = codeOf('apps/web/server/api/admin/users/index.post.ts')
    assert.match(create, /isPublicServiceRole/)
    assert.match(create, /Public portal service roles cannot be assigned to people/)
    const patch = codeOf('apps/web/server/api/admin/users/[id].patch.ts')
    assert.match(patch, /isPublicServiceRole/)
    assert.match(patch, /Public portal service roles cannot be assigned to people/)
  })
})
