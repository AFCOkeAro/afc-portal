import { z } from 'zod'
import { roleProfileTemplate } from '@afc/shared'
import { requireArea } from '../../../utils/admin-guard'
import { loadAccessCoverage } from '../../../utils/access-coverage'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  forgetRoleGrantCaches,
  resolveDirectusRoleId,
} from '../../../utils/custom-grants'
import {
  assertCanManagePermissionTarget,
  loadPermissionTargetUser,
  recordPermissionAudit,
} from '../../../utils/permission-exceptions'

const schema = z.object({
  template: z.string().trim().min(1),
  user_id: z.string().uuid(),
})

/** POST /api/admin/role-profiles/unassign — remove a custom role-profile role from an account. */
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
  if (!template || template.kind !== 'custom_role' || !template.role_name) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That role profile is managed in its existing register',
      data: { code: 'not_assignable_role_profile' },
    })
  }
  const roleName = template.role_name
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
  const currentRoles = Array.isArray(target.staff_roles)
    ? target.staff_roles.map(String).filter(Boolean)
    : []
  if (!currentRoles.includes(roleName) && target.staff_role !== roleName) {
    return { data: { removed: false, user_id: body.user_id, role_name: roleName } }
  }
  const remaining = currentRoles.filter((role) => role !== roleName)
  const nextRoles = remaining.length > 0 ? remaining : ['none']
  const primaryChanged = target.staff_role === roleName
  const primary = primaryChanged
    ? (nextRoles[0] ?? 'none')
    : (target.staff_role ?? 'none')
  const updateBody: Record<string, unknown> = {
    staff_role: primary,
    staff_roles: nextRoles,
  }
  if (primaryChanged) {
    const roleId = await resolveDirectusRoleId(event, adminToken, primary).catch(
      () => null,
    )
    if (roleId) updateBody.role = roleId
  }
  await directusFetch(event, `/users/${encodeURIComponent(body.user_id)}`, {
    accessToken: adminToken,
    method: 'PATCH',
    body: updateBody,
  })
  forgetRoleGrantCaches(roleName)
  await recordPermissionAudit(
    event,
    {
      actorId: scope.session.user.id,
      targetUserId: body.user_id,
      eventType: 'role_profile_unassigned',
      summary: `Removed ${template.label} (${roleName}) from ${target.email ?? body.user_id}`,
      detail: { template: template.key, role_name: roleName, staff_roles: nextRoles },
    },
    adminToken,
  ).catch(() => null)
  return {
    data: {
      removed: true,
      user_id: body.user_id,
      role_name: roleName,
      staff_roles: nextRoles,
    },
  }
})
