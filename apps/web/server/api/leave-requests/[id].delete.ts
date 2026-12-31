import { COLLECTIONS } from '@afc/shared'
import type { H3Event } from 'h3'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan } from '../../utils/portal'

function requireSuperAdmin(scope: Awaited<ReturnType<typeof getPortalScope>>): void {
  const roles = new Set(
    [...(scope.roles ?? []), scope.role].map((entry) => String(entry)),
  )
  if (!roles.has('super_admin')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only a super admin can delete leave requests',
      data: { code: 'super_admin_only' },
    })
  }
}

function requireLeaveId(raw: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(raw)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That leave request id is not valid',
      data: { code: 'invalid_id' },
    })
  }
  return raw
}

async function deleteLeaveRow(event: H3Event, token: string, id: string): Promise<void> {
  const existing = await directusFetch<{ data: { id: string } | null }>(
    event,
    `/items/leave_requests/${id}`,
    { accessToken: token, query: { fields: 'id' } },
  ).catch((error: { statusCode?: number }) => {
    if (error?.statusCode === 404) return { data: null }
    throw error
  })
  if (!existing.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That leave request was not found',
      data: { code: 'not_found' },
    })
  }
  await directusFetch(event, `/items/leave_requests/${id}`, {
    method: 'DELETE',
    accessToken: token,
  })
}

/**
 * DELETE /api/leave-requests/:id — super-admin only hard delete for erroneous
 * or test rows. Ordinary app tokens keep no DELETE grant on the audited
 * register; this route checks the role then uses the server admin token.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, COLLECTIONS.leaveRequests, 'read')
  requireSuperAdmin(scope)
  const id = requireLeaveId(String(getRouterParam(event, 'id') ?? ''))
  const token = await directusAdminToken(event)
  await deleteLeaveRow(event, token, id)
  console.info(
    JSON.stringify({
      operation: 'leave-requests.delete',
      user: scope.session.user.id,
      id,
    }),
  )
  return { data: { id, deleted: true } }
})
