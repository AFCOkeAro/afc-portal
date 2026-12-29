import { z } from 'zod'
import { roleProfileTemplate } from '@afc/shared'
import { requireArea } from '../../../utils/admin-guard'
import {
  coverageAllowsAssignment,
  loadAccessCoverage,
} from '../../../utils/access-coverage'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  assertCanManagePermissionTarget,
  loadPermissionTargetUser,
  recordPermissionAudit,
} from '../../../utils/permission-exceptions'
import { ensureRoleProfileRole } from '../../../utils/role-profiles'

const schema = z.object({
  template: z.string().trim().min(1),
  user_id: z.string().uuid(),
  branch: z.string().uuid().nullable().optional(),
  zone: z.string().uuid().nullable().optional(),
  area: z.string().uuid().nullable().optional(),
})

/**
 * POST /api/admin/role-profiles/assign — ensure a custom-role template role
 * and append it to an existing account, optionally setting its branch/zone/
 * area scope. Structural/positional templates keep their existing owning
 * registers and are refused here.
 */
export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a role profile and an account',
      data: { code: 'validation_error' },
    })
  }
  const body = parsed.data
  const template = roleProfileTemplate(body.template)
  if (!template || template.kind !== 'custom_role') {
    throw createError({
      statusCode: 400,
      statusMessage: 'That role profile is assigned through its existing register',
      data: { code: 'not_assignable_role_profile' },
    })
  }
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  const target = await loadPermissionTargetUser(event, adminToken, body.user_id)
  if (!target) {
    throw createError({
      statusCode: 404,
      statusMessage: 'User not found',
      data: { code: 'not_found' },
    })
  }
  assertCanManagePermissionTarget(scope, target, coverage)

  const branch = body.branch === undefined ? (target.branch ?? null) : body.branch
  let zone = body.zone === undefined ? (target.zone ?? null) : body.zone
  let area = body.area === undefined ? (target.area ?? null) : body.area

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
    if (zone && branchZone && zone !== branchZone) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That branch is not in the selected zone',
        data: {
          code: 'validation_error',
          fields: { branch: 'Branch is not in the selected zone' },
        },
      })
    }
    if (!zone) zone = branchZone
    if (!area) area = branchArea
  }
  if (zone) {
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
  if (!branch && !zone && !area) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Set branch or zone coverage before assigning this role profile',
      data: { code: 'validation_error', fields: { branch: 'Scope required' } },
    })
  }
  const actorIsSuper = scope.roles.map(String).includes('super_admin')
  if (!actorIsSuper) {
    if (scope.roles.includes('area_admin') && area && area !== scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only assign coverage inside your own area',
        data: { code: 'out_of_scope' },
      })
    }
    if (!coverageAllowsAssignment(coverage, { branch, zone, area })) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That coverage is outside the branches you cover',
        data: { code: 'out_of_scope' },
      })
    }
  }

  const ensured = await ensureRoleProfileRole(event, adminToken, template)
  const currentRoles = Array.isArray(target.staff_roles)
    ? target.staff_roles.map(String).filter(Boolean)
    : []
  const baseRoles = currentRoles.length
    ? currentRoles
    : target.staff_role && target.staff_role !== 'none'
      ? [target.staff_role]
      : []
  const nextRoles = [
    ...new Set([...baseRoles.filter((role) => role !== 'none'), ensured.roleName]),
  ]
  const primary =
    target.staff_role && target.staff_role !== 'none'
      ? target.staff_role
      : ensured.roleName
  const updateBody: Record<string, unknown> = {
    staff_roles: nextRoles,
    staff_role: primary,
    branch,
    branch_ids: branch ? [branch] : [],
    zone,
    zone_ids: zone ? [zone] : [],
    area,
  }
  if (primary === ensured.roleName) updateBody.role = ensured.roleId
  await directusFetch(event, `/users/${encodeURIComponent(body.user_id)}`, {
    accessToken: adminToken,
    method: 'PATCH',
    body: updateBody,
  })
  await recordPermissionAudit(
    event,
    {
      actorId: scope.session.user.id,
      targetUserId: body.user_id,
      eventType: 'role_profile_assigned',
      summary: `Assigned ${template.label} (${ensured.roleName}) to ${target.email ?? body.user_id}`,
      detail: {
        template: template.key,
        role_name: ensured.roleName,
        branch,
        zone,
        area,
        staff_roles: nextRoles,
      },
    },
    adminToken,
  ).catch(() => null)
  return {
    data: {
      template: template.key,
      role_name: ensured.roleName,
      role_ready: true,
      user_id: body.user_id,
      staff_roles: nextRoles,
      primary_role: primary,
      scope: { branch, zone, area },
    },
  }
})
