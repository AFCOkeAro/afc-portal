import { requireArea } from '../../../../../utils/admin-guard'
import { loadAccessCoverage } from '../../../../../utils/access-coverage'
import { directusFetch } from '../../../../../utils/directus'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import {
  assertCanManagePermissionTarget,
  forgetUserPermissionExceptionCache,
  loadPermissionTargetUser,
  recordPermissionAudit,
  type PermissionExceptionRow,
} from '../../../../../utils/permission-exceptions'

/**
 * DELETE /api/admin/users/:id/exceptions/:exceptionId — revoke one temporary
 * exception. The row is kept with revoked_at/revoked_by stamped for audit.
 */
export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const exceptionId = String(getRouterParam(event, 'exceptionId') ?? '')
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  const target = await loadPermissionTargetUser(event, adminToken, id)
  if (!target) {
    throw createError({
      statusCode: 404,
      statusMessage: 'User not found',
      data: { code: 'not_found' },
    })
  }
  assertCanManagePermissionTarget(scope, target, coverage)

  const found = await directusFetch<{ data: PermissionExceptionRow | null }>(
    event,
    `/items/permission_exceptions/${encodeURIComponent(exceptionId)}`,
    {
      accessToken: adminToken,
      query: {
        fields:
          'id,user_id,collection,action,effect,reason,expires_at,created_by,created_at,revoked_at,revoked_by',
      },
    },
  ).catch(() => null)
  const row = found?.data
  if (!row || String(row.user_id) !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Exception not found for that user',
      data: { code: 'not_found' },
    })
  }
  if (row.revoked_at) {
    return { data: { revoked: true, already: true } }
  }
  const revokedAt = new Date().toISOString()
  await directusFetch(
    event,
    `/items/permission_exceptions/${encodeURIComponent(exceptionId)}`,
    {
      accessToken: adminToken,
      method: 'PATCH',
      body: { revoked_at: revokedAt, revoked_by: scope.session.user.id },
    },
  )
  forgetUserPermissionExceptionCache(id)
  await recordPermissionAudit(
    event,
    {
      actorId: scope.session.user.id,
      targetUserId: id,
      eventType: 'exception_revoked',
      summary: `Revoked ${row.effect} exception ${row.collection}:${row.action} for ${target.email ?? id}`,
      detail: {
        exception_id: row.id,
        collection: row.collection,
        action: row.action,
        effect: row.effect,
        revoked_at: revokedAt,
      },
    },
    adminToken,
  ).catch(() => null)
  return { data: { revoked: true, already: false } }
})
