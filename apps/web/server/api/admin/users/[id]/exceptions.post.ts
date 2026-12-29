import { COLLECTIONS } from '@afc/shared'
import { requireArea } from '../../../../utils/admin-guard'
import { loadAccessCoverage } from '../../../../utils/access-coverage'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  assertCanManagePermissionTarget,
  forgetUserPermissionExceptionCache,
  isPermissionExceptionActive,
  loadPermissionTargetUser,
  loadUserPermissionExceptions,
  recordPermissionAudit,
  type PermissionExceptionRow,
} from '../../../../utils/permission-exceptions'

const ACTIONS = ['create', 'read', 'update', 'delete'] as const
const EFFECTS = ['grant', 'revoke'] as const
const MAX_DAYS = 90
const MAX_MS = MAX_DAYS * 24 * 60 * 60 * 1000

function staleField(fields: Record<string, string>, message: string): never {
  throw createError({
    statusCode: 400,
    statusMessage: message,
    data: { code: 'validation_error', fields },
  })
}

/**
 * POST /api/admin/users/:id/exceptions — add a temporary per-user exception.
 *
 * Area/super admins only, inside their coverage and respecting the same target
 * discipline as role assignment. Exceptions cannot touch Directus system
 * collections, must carry a reason, and expire within 90 days. Every write is
 * recorded in permission_audit_log.
 */
export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const body = await readBody<Record<string, unknown>>(event)

  const collection = typeof body?.collection === 'string' ? body.collection.trim() : ''
  const action = typeof body?.action === 'string' ? body.action.trim() : ''
  const effect = typeof body?.effect === 'string' ? body.effect.trim() : ''
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  const expiresRaw = typeof body?.expires_at === 'string' ? body.expires_at.trim() : ''

  const portalCollections = new Set(
    Object.values(COLLECTIONS).filter((name) => !String(name).startsWith('directus_')),
  )
  if (!collection || !portalCollections.has(collection as never)) {
    staleField(
      { collection: 'Unknown or protected collection' },
      'Choose a portal collection',
    )
  }
  if (!ACTIONS.includes(action as (typeof ACTIONS)[number])) {
    staleField({ action: 'Unknown action' }, 'Choose a valid action')
  }
  if (!EFFECTS.includes(effect as (typeof EFFECTS)[number])) {
    staleField({ effect: 'Unknown effect' }, 'Choose grant or revoke')
  }
  if (reason.length < 5 || reason.length > 500) {
    staleField(
      { reason: 'Give a reason of 5–500 characters' },
      'A reason is required for every exception',
    )
  }
  const expiresAt = new Date(expiresRaw)
  const now = Date.now()
  if (!expiresRaw || Number.isNaN(expiresAt.getTime())) {
    staleField({ expires_at: 'Choose an expiry date and time' }, 'Choose a valid expiry')
  }
  if (expiresAt.getTime() <= now) {
    staleField(
      { expires_at: 'Expiry must be in the future' },
      'Expiry must be in the future',
    )
  }
  if (expiresAt.getTime() > now + MAX_MS) {
    staleField(
      { expires_at: `Expiry cannot exceed ${MAX_DAYS} days` },
      `Temporary exceptions expire within ${MAX_DAYS} days`,
    )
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
  assertCanManagePermissionTarget(scope, target, coverage)

  const existing = await loadUserPermissionExceptions(event, id, {
    token: adminToken,
  })
  if (
    existing.some(
      (row) =>
        isPermissionExceptionActive(row) &&
        row.collection === collection &&
        String(row.action) === action,
    )
  ) {
    throw createError({
      statusCode: 409,
      statusMessage: 'An active exception already exists for that capability',
      data: { code: 'exception_exists' },
    })
  }

  const created = await directusFetch<{ data: PermissionExceptionRow }>(
    event,
    '/items/permission_exceptions',
    {
      accessToken: adminToken,
      method: 'POST',
      body: {
        user_id: id,
        collection,
        action,
        effect,
        reason,
        expires_at: expiresAt.toISOString(),
        created_by: scope.session.user.id,
      },
    },
  )
  forgetUserPermissionExceptionCache(id)
  await recordPermissionAudit(
    event,
    {
      actorId: scope.session.user.id,
      targetUserId: id,
      eventType: 'exception_created',
      summary: `${effect === 'grant' ? 'Granted' : 'Revoked'} ${collection}:${action} for ${target.email ?? id} until ${expiresAt.toISOString()} — ${reason}`,
      detail: {
        exception_id: created.data.id,
        collection,
        action,
        effect,
        reason,
        expires_at: expiresAt.toISOString(),
      },
    },
    adminToken,
  ).catch(() => null)
  return { data: created.data }
})
