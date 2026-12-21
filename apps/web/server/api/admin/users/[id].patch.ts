import { STAFF_ROLES, primaryStaffRole } from '@afc/shared'
import { requireAccessViewer, requireSuperAdmin } from '../../../utils/admin-guard'
import {
  coverageAllowsAssignment,
  coverageAllowsUser,
  loadAccessCoverage,
} from '../../../utils/access-coverage'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import { isPublicServiceRole } from '../../../utils/custom-grants'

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
  const scope = await requireAccessViewer(event)
  const actor = scope.session.user
  const adminToken = await directusAdminToken(event)
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = await readBody<Record<string, unknown>>(event)

  const requestedRoles = Array.isArray(body?.staff_roles)
    ? body.staff_roles
        .map((value) => asText(value, 60))
        .filter((value): value is string => Boolean(value))
    : []
  const roleInput =
    requestedRoles.length > 0
      ? requestedRoles
      : [asText(body?.staff_role, 60)].filter((value): value is string => Boolean(value))
  if (roleInput.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A staff role is required',
      data: { code: 'validation_error', fields: { staff_role: 'Required' } },
    })
  }
  const staffRoles = [...new Set(roleInput)]
  if (staffRoles.some((roleKey) => isPublicServiceRole(roleKey))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Public portal service roles cannot be assigned to people',
      data: { code: 'validation_error', fields: { staff_role: 'Not allowed' } },
    })
  }
  const staffRole = String(primaryStaffRole(staffRoles))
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
  if (
    actor.staffRole === 'zone_admin' &&
    ['super_admin', 'Administrator', 'area_admin', 'zone_admin'].includes(staffRole)
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Zone admins can only assign branch-level roles',
      data: { code: 'forbidden' },
    })
  }
  let roleId: string | null = null
  for (const roleKey of staffRoles) {
    const builtInRole = (STAFF_ROLES as readonly string[]).includes(roleKey)
    const roleName = builtInRole ? (BUILT_IN_ROLE_NAMES[roleKey] ?? null) : roleKey
    if (!roleName) {
      throw createError({
        statusCode: 400,
        statusMessage: `No Directus role for “${roleKey}”`,
        data: { code: 'validation_error', fields: { staff_role: 'Unknown role' } },
      })
    }
    const foundRoleId = await roleIdByName(event, adminToken, roleName)
    if (!foundRoleId) {
      throw createError({
        statusCode: 400,
        statusMessage: builtInRole
          ? `Seeded Directus role “${roleName}” is missing`
          : `No Directus role named “${roleKey}” — create it on the Roles tab first`,
        data: { code: 'validation_error', fields: { staff_role: 'Unknown role' } },
      })
    }
    if (roleKey === staffRole) roleId = foundRoleId
  }
  if (!roleId) roleId = await roleIdByName(event, adminToken, staffRole)

  // AFC-1427: target discipline. Before this route checked nothing about the
  // TARGET — any area admin could re-scope, demote or kneecap ANY account,
  // including a super admin's, and including their own.
  interface TargetUser {
    id: string
    staff_role: string | null
    staff_roles?: string[] | null
    branch: string | null
    zone: string | null
    area: string | null
  }
  const target = await directusFetch<{ data: TargetUser | null }>(event, `/users/${id}`, {
    accessToken: adminToken,
    query: { fields: 'id,staff_role,staff_roles,branch,zone,area' },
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
      target.data.staff_role === 'area_admin' ||
      (Array.isArray(target.data.staff_roles) &&
        target.data.staff_roles.some(
          (role) => role === 'super_admin' || role === 'area_admin',
        ))) &&
    actor.staffRole !== 'super_admin'
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Super admins and area admins are managed by a super admin',
      data: { code: 'forbidden' },
    })
  }
  if (actor.staffRole === 'zone_admin' && target.data.staff_role === 'zone_admin') {
    throw createError({
      statusCode: 403,
      statusMessage: 'Zone admins cannot edit other zone admins',
      data: { code: 'forbidden' },
    })
  }
  if (
    !coverage.all &&
    !coverageAllowsUser(coverage, {
      branch: target.data.branch,
      zone: target.data.zone,
      area: target.data.area,
    })
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That user is outside the branches you cover',
      data: { code: 'out_of_scope' },
    })
  }

  const branch = asUuid(body?.branch)
  const zone = asUuid(body?.zone)
  let area = asUuid(body?.area)

  // Branch + zone semantics: a branch grant alone is single-branch scope;
  // a zone grant is zone-wide; selecting both is valid only when the branch
  // belongs to that zone (the zone then governs the effective scope). A
  // mismatched pair is rejected rather than silently widening the union.
  if (branch) {
    const branchRow = await directusFetch<{
      data: { zone: string | null; area: string | null } | null
    }>(event, `/items/branches/${encodeURIComponent(branch)}`, {
      accessToken: adminToken,
      query: { fields: 'zone,area' },
    }).catch(() => null)
    if (!branchRow?.data) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Unknown branch',
        data: { code: 'validation_error', fields: { branch: 'Unknown branch' } },
      })
    }
    const branchZone = branchRow.data.zone ? String(branchRow.data.zone) : null
    const branchArea = branchRow.data.area ? String(branchRow.data.area) : null
    if (zone && branchZone && branchZone !== zone) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That branch is not in the selected zone',
        data: {
          code: 'validation_error',
          fields: { branch: 'Branch is not in the selected zone' },
        },
      })
    }
    if (!area) area = branchArea
  }
  if (zone && !branch) {
    const zoneRow = await directusFetch<{
      data: { area: string | null } | null
    }>(event, `/items/zones/${encodeURIComponent(zone)}`, {
      accessToken: adminToken,
      query: { fields: 'area' },
    }).catch(() => null)
    if (!zoneRow?.data) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Unknown zone',
        data: { code: 'validation_error', fields: { zone: 'Unknown zone' } },
      })
    }
    if (!area) area = zoneRow.data.area ? String(zoneRow.data.area) : null
  }

  // AFC-1427: scope containment, extended (Dec 2026) so zone admins may
  // assign users inside their covered zone branches while area admins stay
  // inside their own area. An area admin without an area link fails closed.
  if (actor.staffRole !== 'super_admin') {
    if (actor.staffRole === 'area_admin' && !scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your account has no area link, so it cannot assign user scope',
        data: { code: 'out_of_scope' },
      })
    }
    if (branch) {
      const branchRow = await directusFetch<{
        data: { zone: string | null; area: string | null } | null
      }>(event, `/items/branches/${branch}`, {
        accessToken: adminToken,
        query: { fields: 'zone,area' },
      }).catch(() => null)
      if (!branchRow?.data) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Unknown branch',
          data: { code: 'validation_error', fields: { branch: 'Unknown branch' } },
        })
      }
      if (
        actor.staffRole === 'area_admin' &&
        branchRow.data.area &&
        branchRow.data.area !== scope.areaId
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your area',
          data: { code: 'out_of_scope' },
        })
      }
    }
    if (zone) {
      const zoneRow = await directusFetch<{
        data: { area: string | null } | null
      }>(event, `/items/zones/${zone}`, {
        accessToken: adminToken,
        query: { fields: 'area' },
      }).catch(() => null)
      if (!zoneRow?.data) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Unknown zone',
          data: { code: 'validation_error', fields: { zone: 'Unknown zone' } },
        })
      }
      if (
        actor.staffRole === 'area_admin' &&
        zoneRow.data.area &&
        zoneRow.data.area !== scope.areaId
      ) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That zone is outside your area',
          data: { code: 'out_of_scope' },
        })
      }
    }
    if (area && actor.staffRole === 'area_admin' && area !== scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only assign users inside your own area',
        data: { code: 'out_of_scope' },
      })
    }
    if (actor.staffRole === 'zone_admin' && !branch && !zone) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Choose a branch inside your zone',
        data: { code: 'out_of_scope' },
      })
    }
    if (!coverageAllowsAssignment(coverage, { branch, zone, area })) {
      throw createError({
        statusCode: 403,
        statusMessage:
          actor.staffRole === 'zone_admin'
            ? 'That coverage is outside the branches you cover'
            : 'You can only assign users inside your own area',
        data: { code: 'out_of_scope' },
      })
    }
  }

  await directusFetch(event, `/users/${id}`, {
    accessToken: adminToken,
    method: 'PATCH',
    body: {
      staff_role: staffRole,
      staff_roles: staffRoles,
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
