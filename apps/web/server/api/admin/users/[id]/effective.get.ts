import { requireAccessViewer } from '../../../../utils/admin-guard'
import { coverageAllowsUser, loadAccessCoverage } from '../../../../utils/access-coverage'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { resolveEffectivePermissionsForUser } from '../../../../utils/effective-permissions'
import {
  loadPermissionTargetUser,
  recordPermissionAudit,
} from '../../../../utils/permission-exceptions'

/**
 * GET /api/admin/users/:id/effective — read-only effective access preview.
 *
 * Returns the target account's roles, scope, section gates, effective grants,
 * visible menu and temporary exceptions. Never impersonates or writes as the
 * target. The view is recorded in permission_audit_log.
 */
export default defineEventHandler(async (event) => {
  const scope = await requireAccessViewer(event)
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A user id is required',
      data: { code: 'validation_error' },
    })
  }
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  const target = await loadPermissionTargetUser(event, adminToken, id)
  if (!target) {
    throw createError({
      statusCode: 404,
      statusMessage: 'User not found',
      data: { code: 'not_found' },
    })
  }
  if (
    !coverageAllowsUser(coverage, {
      branch: target.branch,
      zone: target.zone,
      area: target.area,
    })
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That user is outside the branches you cover',
      data: { code: 'out_of_scope' },
    })
  }
  const preview = await resolveEffectivePermissionsForUser(event, id, adminToken)
  await recordPermissionAudit(
    event,
    {
      actorId: scope.session.user.id,
      targetUserId: id,
      eventType: 'effective_preview',
      summary: `Previewed effective access for ${target.email ?? target.id}`,
      detail: { roles: preview.roles, scoped: preview.scoped },
    },
    adminToken,
  ).catch(() => null)
  return { data: preview }
})
