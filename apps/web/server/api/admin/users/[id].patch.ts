import { STAFF_ROLES } from '@afc/shared'
import { requireArea, requireSuperAdmin } from '../../../utils/admin-guard'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'

/**
 * PATCH /api/admin/users/:id — assign a role and scope links (AFC-669).
 * Area admins only, except assigning `super_admin` (AFC-1077): that maps to
 * the Directus Administrator system role, which bypasses every Directus
 * policy, so only a super admin may assign it.
 * Sets the portal `staff_role` (what the code matrix and the custom-grant
 * loader enforce) together with the Directus `role` (what the Directus
 * policy layer enforces on data reads) and the branch / zone / area scope
 * links the server filters rows by. Both layers move together, so a bundle
 * assignment can never grant routes without data or data without routes.
 *
 * Custom staff-role values are accepted only when a Directus role of that
 * exact name exists; built-ins map to the seeded display-name roles.
 *
 * TARGET DISCIPLINE (AFC-1427, 2026-12-08 security review H1/H3). Before
 * any write, the route refuses: self-edits (only a super admin may change
 * their own account here), targets whose current staff_role outranks the
 * actor (super admin and fellow area-admin accounts are super-admin
 * managed — demotion included), minting an `area_admin` peer, and coverage
 * links outside the actor's area (an area admin grafts users into their own
 * area only — branch/zone/area links were previously accepted as raw
 * UUIDs).
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const BUILT_IN_ROLE_NAMES: Record<string, string> = {
  super_admin: 'Administrator',
  area_admin: 'Area Admin',
  zone_admin: 'Zone Admin',
  branch_admin: 'Branch Admin',
  registration_assistant: 'Registration Assistant',
  registration_desk: 'Registration Desk',
  department_leader: 'Department Leader',
  volunteer: 'Volunteer',
  none: 'No Access',
}

function asUuid(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  return UUID_PATTERN.test(value.trim()) ? value.trim() : null
}

function asText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null
  return value.trim().slice(0, max)
}

async function roleIdByName(
  event: Parameters<typeof directusFetch>[0],
  token: string,
  name: string,
): Promise<string | null> {
  const match = await directusFetch<{ data: Array<{ id: string }> }>(event, '/roles', {
    accessToken: token,
    query: { filter: { name: { _eq: name } }, fields: 'id', limit: 1 },
  })
  return (match.data ?? [])[0]?.id ?? null
}

export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
  const actor = scope.session.user
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = await readBody<Record<string, unknown>>(event)

  const staffRole = asText(body?.staff_role, 60)
  if (!staffRole) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A staff role is required',
      data: { code: 'validation_error', fields: { staff_role: 'Required' } },
    })
  }
  // AFC-1077: promoting to super_admin is a one-way door — it maps to the
  // Directus Administrator system role, which bypasses every Directus
  // policy. Only a super admin may assign it (either spelling the selects
  // submit); area admins keep every other assignment.
  if (staffRole === 'super_admin' || staffRole === 'Administrator') {
    await requireSuperAdmin(event)
  }
  // AFC-1427 (2026-12-08 security review H1/H3): minting an area_admin is
  // creating a peer — the rank that manages roles, permissions and users —
  // so it sits behind the same one-way door as super_admin. Without this, an
  // area admin could mint new area admins (and graft them into any area's
  // data through the scope links below).
  if (staffRole === 'area_admin' && actor.staffRole !== 'super_admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Area admins are minted by a super admin',
      data: { code: 'forbidden' },
    })
  }
  const builtIn = (STAFF_ROLES as readonly string[]).includes(staffRole)
  const roleName = builtIn ? (BUILT_IN_ROLE_NAMES[staffRole] ?? null) : staffRole
  if (!roleName) {
    throw createError({
      statusCode: 400,
      statusMessage: `No Directus role for “${staffRole}”`,
      data: { code: 'validation_error', fields: { staff_role: 'Unknown role' } },
    })
  }
  const roleId = await roleIdByName(event, adminToken, roleName)
  if (!roleId) {
    throw createError({
      statusCode: 400,
      statusMessage: builtIn
        ? `Seeded Directus role “${roleName}” is missing`
        : `No Directus role named “${staffRole}” — create it on the Roles tab first`,
      data: { code: 'validation_error', fields: { staff_role: 'Unknown role' } },
    })
  }

  // AFC-1427: target discipline. Before this route checked nothing about the
  // TARGET — any area admin could re-scope, demote or kneecap ANY account,
  // including a super admin's, and including their own.
  interface TargetUser {
    id: string
    staff_role: string | null
  }
  const target = await directusFetch<{ data: TargetUser | null }>(event, `/users/${id}`, {
    accessToken: adminToken,
    query: { fields: 'id,staff_role' },
  }).catch(() => null)
  if (!target?.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'User not found',
      data: { code: 'not_found' },
    })
  }
  // Self-edit: the account a user most wants to elevate is their own. Only a
  // super admin may change their own account through this route.
  if (target.data.id === actor.id && actor.staffRole !== 'super_admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Ask a super admin to change your own account',
      data: { code: 'self_edit_forbidden' },
    })
  }
  // Equal-or-higher targets: super admin and area-admin accounts are managed
  // by a super admin only. (Demotion is as dangerous as promotion here: the
  // old code let an area admin set a super admin's staff_role to 'volunteer'.)
  if (
    (target.data.staff_role === 'super_admin' ||
      target.data.staff_role === 'area_admin') &&
    actor.staffRole !== 'super_admin'
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Super admins and area admins are managed by a super admin',
      data: { code: 'forbidden' },
    })
  }

  const branch = asUuid(body?.branch)
  const zone = asUuid(body?.zone)
  const area = asUuid(body?.area)

  // AFC-1427: scope containment. An area admin may only graft a user into
  // their OWN area — before this check, the coverage links accepted any
  // UUIDs, so an area admin could point a user (or their own volunteer) at
  // another area's branch/zone/area and read that area's rows through the
  // portal's scope filters. The editor UI derives `area` from the selected
  // branch, so the branch is the authority; the zone and the explicit area
  // link are checked against the actor's area too. Unresolvable links
  // (branch with no area set) stay allowed: the picker that feeds this route
  // is already area-scoped, and this is the backstop, not the only gate.
  if (actor.staffRole !== 'super_admin') {
    if (!scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your account has no area link, so it cannot assign user scope',
        data: { code: 'out_of_scope' },
      })
    }
    if (branch) {
      const branchRow = await directusFetch<{ data: { area: string | null } | null }>(
        event,
        `/items/branches/${branch}`,
        { accessToken: adminToken, query: { fields: 'area' } },
      ).catch(() => null)
      if (!branchRow?.data) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Unknown branch',
          data: { code: 'validation_error', fields: { branch: 'Unknown branch' } },
        })
      }
      if (branchRow.data.area && branchRow.data.area !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your area',
          data: { code: 'out_of_scope' },
        })
      }
    }
    if (zone) {
      const zoneRow = await directusFetch<{ data: { area: string | null } | null }>(
        event,
        `/items/zones/${zone}`,
        { accessToken: adminToken, query: { fields: 'area' } },
      ).catch(() => null)
      if (!zoneRow?.data) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Unknown zone',
          data: { code: 'validation_error', fields: { zone: 'Unknown zone' } },
        })
      }
      if (zoneRow.data.area && zoneRow.data.area !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That zone is outside your area',
          data: { code: 'out_of_scope' },
        })
      }
    }
    if (area && area !== scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only assign users inside your own area',
        data: { code: 'out_of_scope' },
      })
    }
  }

  await directusFetch(event, `/users/${id}`, {
    accessToken: adminToken,
    method: 'PATCH',
    body: {
      staff_role: staffRole,
      role: roleId,
      branch,
      branch_ids: branch ? [branch] : [],
      zone,
      zone_ids: zone ? [zone] : [],
      area,
    },
  })
  return { data: { updated: true } }
})
