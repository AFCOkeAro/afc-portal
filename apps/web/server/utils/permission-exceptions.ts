import type { H3Event } from 'h3'
import type { Grant, PermissionAction } from '@afc/shared'
import { userStaffRoles } from '@afc/shared'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { canonicalPortalRoles, type RoleOverride } from './custom-grants'
import { coverageAllowsUser, type AccessCoverage } from './access-coverage'
import type { PortalScope } from './portal'

/**
 * Temporary per-user permission exceptions (batch 59).
 *
 * Exceptions are additive deltas on top of a user's role profiles/scope:
 * `grant` opens one capability temporarily and `revoke` denies it even when
 * a role grants it. Every row carries a reason and an expiry; rows are never
 * deleted, only stamped revoked, so the table doubles as an audit record.
 * Expired and revoked rows never affect permission resolution.
 */
export interface PermissionExceptionRow {
  id: string
  user_id: string
  collection: string
  action: PermissionAction | string
  effect: 'grant' | 'revoke'
  reason: string
  expires_at: string
  created_by: string | null
  created_at: string
  revoked_at: string | null
  revoked_by: string | null
}

const EXCEPTION_FIELDS =
  'id,user_id,collection,action,effect,reason,expires_at,created_by,created_at,revoked_at,revoked_by'

const activeCache = new Map<string, { at: number; rows: PermissionExceptionRow[] }>()
const ACTIVE_CACHE_TTL_MS = 15_000

export function forgetUserPermissionExceptionCache(userId?: string): void {
  if (userId) activeCache.delete(userId)
  else activeCache.clear()
}

export function isPermissionExceptionActive(
  row: Pick<PermissionExceptionRow, 'revoked_at' | 'expires_at'>,
  now = Date.now(),
): boolean {
  if (row.revoked_at) return false
  const expires = new Date(row.expires_at).getTime()
  return Number.isFinite(expires) && expires > now
}

export async function loadUserPermissionExceptions(
  event: H3Event,
  userId: string,
  options: { includeInactive?: boolean; token?: string } = {},
): Promise<PermissionExceptionRow[]> {
  if (!userId) return []
  if (!options.includeInactive) {
    const hit = activeCache.get(userId)
    if (hit && Date.now() - hit.at < ACTIVE_CACHE_TTL_MS) return hit.rows
  }
  try {
    const token = options.token ?? (await directusAdminToken(event))
    const filter: Record<string, unknown> = { user_id: { _eq: userId } }
    if (!options.includeInactive) filter.revoked_at = { _null: true }
    const res = await directusFetch<{ data: PermissionExceptionRow[] }>(
      event,
      '/items/permission_exceptions',
      {
        accessToken: token,
        query: {
          filter,
          fields: EXCEPTION_FIELDS,
          sort: '-created_at',
          limit: -1,
        },
      },
    )
    const rows = res.data ?? []
    if (options.includeInactive) return rows
    const active = rows.filter((row) => isPermissionExceptionActive(row))
    activeCache.set(userId, { at: Date.now(), rows: active })
    return active
  } catch {
    return []
  }
}

export function exceptionsAsOverrides(
  rows: readonly PermissionExceptionRow[],
): RoleOverride[] {
  return rows
    .filter((row) => isPermissionExceptionActive(row))
    .map((row) => ({
      collection: row.collection,
      action: String(row.action),
      effect: row.effect,
    }))
}

/**
 * Apply active user exceptions to a merged grant list. Revokes win over every
 * other source; grants append only where the capability is not already held.
 */
export function applyUserPermissionExceptions(
  grants: readonly Grant[],
  rows: readonly PermissionExceptionRow[],
): Grant[] {
  const active = rows.filter((row) => isPermissionExceptionActive(row))
  const revoked = new Set(
    active
      .filter((row) => row.effect === 'revoke')
      .map((row) => `${row.collection}:${row.action}`),
  )
  const kept = grants.filter(
    (grant) => !revoked.has(`${grant.collection}:${grant.action}`),
  )
  const have = new Set(kept.map((grant) => `${grant.collection}:${grant.action}`))
  for (const row of active) {
    if (row.effect !== 'grant') continue
    const key = `${row.collection}:${row.action}`
    if (revoked.has(key) || have.has(key)) continue
    kept.push({
      collection: row.collection as Grant['collection'],
      action: row.action as PermissionAction,
      scope: 'all',
      note: 'temporary user exception',
    })
    have.add(key)
  }
  return kept
}

export interface PermissionAuditRow {
  id: string
  actor_id: string | null
  target_user_id: string | null
  event_type: string
  summary: string
  detail: Record<string, unknown> | null
  created_at: string
}

export async function recordPermissionAudit(
  event: H3Event,
  input: {
    actorId?: string | null
    targetUserId?: string | null
    eventType: string
    summary: string
    detail?: Record<string, unknown> | null
  },
  token?: string,
): Promise<void> {
  const accessToken = token ?? (await directusAdminToken(event))
  await directusFetch(event, '/items/permission_audit_log', {
    accessToken,
    method: 'POST',
    body: {
      actor_id: input.actorId ?? null,
      target_user_id: input.targetUserId ?? null,
      event_type: input.eventType,
      summary: input.summary.slice(0, 500),
      detail: input.detail ?? null,
    },
  })
}

export async function loadPermissionAudit(
  event: H3Event,
  options: { targetUserId?: string; limit?: number; token?: string } = {},
): Promise<PermissionAuditRow[]> {
  const token = options.token ?? (await directusAdminToken(event))
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200)
  const query: Record<string, unknown> = {
    fields: 'id,actor_id,target_user_id,event_type,summary,detail,created_at',
    sort: '-created_at',
    limit,
  }
  if (options.targetUserId) {
    query.filter = { target_user_id: { _eq: options.targetUserId } }
  }
  const res = await directusFetch<{ data: PermissionAuditRow[] }>(
    event,
    '/items/permission_audit_log',
    { accessToken: token, query },
  ).catch(() => ({ data: [] as PermissionAuditRow[] }))
  return res.data ?? []
}

export interface PermissionTargetUser {
  id: string
  email: string | null
  first_name?: string | null
  last_name?: string | null
  staff_role: string | null
  staff_roles?: string[] | null
  status?: string | null
  branch: string | null
  zone: string | null
  area: string | null
}

export async function loadPermissionTargetUser(
  event: H3Event,
  token: string,
  userId: string,
): Promise<PermissionTargetUser | null> {
  const res = await directusFetch<{ data: PermissionTargetUser | null }>(
    event,
    `/users/${encodeURIComponent(userId)}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,email,first_name,last_name,staff_role,staff_roles,status,branch,zone,area',
      },
    },
  ).catch(() => null)
  return res?.data ?? null
}

function targetRoleKeys(target: PermissionTargetUser): string[] {
  const raw = userStaffRoles({
    staffRole: target.staff_role ?? 'none',
    staffRoles: target.staff_roles ?? undefined,
  })
  return canonicalPortalRoles(raw.map(String)).map(String)
}

/**
 * Mirrors the target discipline on PATCH /api/admin/users/:id: non-super
 * admins cannot edit peers/superiors or their own account, and can only touch
 * users inside their coverage.
 */
export function assertCanManagePermissionTarget(
  scope: PortalScope,
  target: PermissionTargetUser,
  coverage: AccessCoverage,
): void {
  const actorIsSuper = scope.roles.map(String).includes('super_admin')
  if (!actorIsSuper && target.id === scope.session.user.id) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Ask a super admin to change your own permissions',
      data: { code: 'self_edit_forbidden' },
    })
  }
  const targetRoles = targetRoleKeys(target)
  if (
    !actorIsSuper &&
    targetRoles.some((role) => role === 'super_admin' || role === 'area_admin')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Super admins and area admins are managed by a super admin',
      data: { code: 'forbidden' },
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
}
