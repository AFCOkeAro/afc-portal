import type { H3Event } from 'h3'
import {
  IMPERSONATION_AUDIT_COLLECTION,
  impersonationExpiry,
  isImpersonationExpired as isClaimExpired,
  targetRoleOutranksActor,
  userStaffRoles,
  type AuthSession,
  type Grant,
  type ImpersonatedBy,
  type PortalUser,
} from '@afc/shared'
import { grantsForRole } from '@afc/shared/role-matrix'
import { DirectusAuthError, directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { resolvePersonScopeHints } from './person-scope'
import type { PortalScope } from './portal'
import { createItem, throwStoreUnavailable } from './portal'

/**
 * Impersonation enforcement (AFC-684, server-side only).
 *
 * The matrix lives in `@afc/shared/impersonation` as pure predicates; this
 * module does the Directus reads that resolve a target into a scope, writes
 * the audit rows, and computes the intersection of actor and target grants.
 *
 * Fail-closed throughout: a target outside the actor's scope is a 403 with a
 * named code, never a downgrade to an empty view. A missing audit store is a
 * named 503 (`pending_migration_0037`), never a silent start. A bare 500 is
 * never produced here — every Directus failure is mapped.
 */

export interface ResolvedTarget {
  kind: 'user' | 'branch' | 'zone'
  id: string
  /** Effective user the preview session runs as. */
  user: PortalUser
  /** Zone that proved scope membership (null for area-wide user targets). */
  targetZoneId: string | null
  targetIsAreaWide: boolean
  targetLabel?: string
}

interface DirectusUserRow {
  id: string
  email: string
  first_name: string | null
  staff_role: PortalUser['staffRole'] | null
  staff_roles?: string[] | null
  branch: string | null
  branch_ids: string[] | null
  department_ids: string[] | null
  person: string | null
  area: string | null
  zone: string | null
  zone_ids: string[] | null
}

interface BranchRow {
  id: string
  zone: string | null
}

/** Narrower of two scopes wins; unknown pairings deny (`none`). */
function intersectScope(a: Grant['scope'], b: Grant['scope']): Grant['scope'] {
  if (a === b) return a
  if (a === 'none' || b === 'none') return 'none'
  const rank: Record<string, number> = {
    all: 5,
    assigned_zones: 4,
    own_zone: 3,
    assigned_branches: 2,
    own_branch: 2,
    own_department: 1,
    assigned_departments: 1,
    public_only: 0,
    allowlisted_fields: 0,
  }
  return (rank[a] ?? 0) <= (rank[b] ?? 0) ? a : b
}

/**
 * Effective grants = intersection(actor grants, target grants), never union.
 * A collection/action the actor cannot do stays denied even when the target
 * could; a collection/action the target cannot do stays denied even when the
 * actor could. Scope narrows to the tighter of the two.
 */
export function intersectGrants(actor: Grant[], target: Grant[]): Grant[] {
  const byKey = new Map(target.map((g) => [`${g.collection}:${g.action}`, g]))
  const out: Grant[] = []
  for (const a of actor) {
    const t = byKey.get(`${a.collection}:${a.action}`)
    if (!t) continue
    out.push({
      collection: a.collection,
      action: a.action,
      scope: intersectScope(a.scope, t.scope),
    })
  }
  return out.sort((x, y) =>
    `${x.collection}:${x.action}`.localeCompare(`${y.collection}:${y.action}`),
  )
}

export function actorGrantsFor(user: PortalUser): Grant[] {
  return grantsForRole(user.staffRole)
}

export function targetGrantsFor(user: PortalUser): Grant[] {
  return grantsForRole(user.staffRole)
}

/** Throw 403 when impersonating is not active; throw 401 when signed out. */
export function requireImpersonation(data: {
  impersonatedBy?: ImpersonatedBy
}): ImpersonatedBy {
  if (!data.impersonatedBy) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No impersonation is active',
      data: { code: 'not_impersonating' },
    })
  }
  return data.impersonatedBy
}

/** Expired previews behave as ended: the caller exits rather than continues. */
export function throwIfImpersonationExpired(claim: ImpersonatedBy): void {
  if (isClaimExpired(claim)) {
    throw createError({
      statusCode: 401,
      statusMessage: 'The impersonation preview expired — start it again',
      data: { code: 'impersonation_expired' },
    })
  }
}

async function readBranchZone(
  event: H3Event,
  token: string,
  branchId: string,
): Promise<string | null> {
  try {
    const row = await directusFetch<{ data: BranchRow }>(
      event,
      `/items/branches/${branchId}`,
      {
        accessToken: token,
        query: { fields: 'id,zone' },
      },
    )
    return row.data.zone
  } catch (cause) {
    if (cause instanceof DirectusAuthError) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That branch was not found in your scope',
        data: { code: 'branch_not_found' },
      })
    }
    throwStoreUnavailable(cause, 'branch_store', '0002')
  }
}

async function readTargetUser(
  event: H3Event,
  token: string,
  targetUserId: string,
): Promise<DirectusUserRow> {
  try {
    const row = await directusFetch<{ data: DirectusUserRow }>(
      event,
      `/users/${targetUserId}`,
      {
        accessToken: token,
        query: {
          fields: [
            'id',
            'email',
            'first_name',
            'staff_role',
            'staff_roles',
            'branch',
            'branch_ids',
            'department_ids',
            'person',
            'area',
            'zone',
            'zone_ids',
          ].join(','),
        },
      },
    )
    return row.data
  } catch (cause) {
    if (cause instanceof DirectusAuthError) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That user was not found in your scope',
        data: { code: 'user_not_found' },
      })
    }
    throwStoreUnavailable(cause, 'user_store', '0002')
  }
}

/**
 * Resolve a start request into the effective preview user. Performs the
 * fail-closed scope check: out-of-scope targets throw a named 403, they are
 * never rendered as an empty view.
 */
export async function resolveImpersonationTarget(
  event: H3Event,
  scope: PortalScope,
  input: { targetUserId?: string; branchId?: string; zoneId?: string },
): Promise<ResolvedTarget> {
  const actor = scope.session.user

  if (input.targetUserId) {
    const target = await readTargetUser(event, scope.token, input.targetUserId)
    // Self-impersonation is pointless and audit noise: refuse it plainly.
    if (target.id === actor.id) {
      throw createError({
        statusCode: 400,
        statusMessage: 'You are already signed in as that user',
        data: { code: 'cannot_impersonate_self' },
      })
    }
    // Outranks gate (AFC-690 R2 fix): a user-target preview keeps the
    // target's staffRole, and getPortalScope derives isArea from it — so
    // without this, an area_admin previewing a super_admin user acts with
    // super grants, and a zone_admin previewing an area_admin user (even a
    // branch-scoped one) flips isArea to true. The scope gate cannot catch
    // either: area actors pass every scope check. Deny strictly-wider roles
    // here, before any scope read. Equal ranks still pass to the scope gate;
    // lower ranks are a downgrade by construction.
    if (targetRoleOutranksActor(actor.staffRole, target.staff_role ?? 'none')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That user holds a wider role than yours — preview denied',
        data: { code: 'target_role_outranks_actor' },
      })
    }
    const targetBranchIds = [
      ...new Set(
        [target.branch, ...(target.branch_ids ?? [])].filter(
          (v): v is string => typeof v === 'string' && v.length > 0,
        ),
      ),
    ]
    const targetZoneIds = [
      ...new Set(
        [target.zone, ...(target.zone_ids ?? [])].filter(
          (v): v is string => typeof v === 'string' && v.length > 0,
        ),
      ),
    ]
    let targetAreaId = target.area
    if (
      target.person &&
      !targetAreaId &&
      targetBranchIds.length === 0 &&
      targetZoneIds.length === 0
    ) {
      const adminToken = await directusAdminToken(event).catch(() => scope.token)
      const hints = await resolvePersonScopeHints(event, adminToken, target.person).catch(
        () => ({ areaId: null, zoneId: null, branchId: null, level: null }),
      )
      if (hints.areaId) targetAreaId = hints.areaId
      if (hints.zoneId && !targetZoneIds.includes(hints.zoneId))
        targetZoneIds.push(hints.zoneId)
      if (hints.branchId && !targetBranchIds.includes(hints.branchId)) {
        targetBranchIds.push(hints.branchId)
      }
    }
    const targetIsAreaWide =
      ((target.staff_role === 'super_admin' || target.staff_role === 'area_admin') &&
        targetBranchIds.length === 0 &&
        targetZoneIds.length === 0) ||
      Boolean(targetAreaId && targetBranchIds.length === 0 && targetZoneIds.length === 0)
    // A branch-scoped target proves membership through its single zone; an
    // area-wide target has no zone and only an area actor may reach it.
    let targetZoneId: string | null = target.zone ?? targetZoneIds[0] ?? null
    if (!targetZoneId && targetBranchIds.length > 0) {
      targetZoneId = await readBranchZone(event, scope.token, targetBranchIds[0]!)
    }
    assertInScope(scope, targetZoneId, targetIsAreaWide, 'user_out_of_scope')
    return {
      kind: 'user',
      id: target.id,
      targetLabel: target.email,
      user: {
        id: target.id,
        email: target.email,
        firstName: target.first_name,
        staffRole: target.staff_role ?? 'none',
        staffRoles:
          Array.isArray(target.staff_roles) && target.staff_roles.length > 0
            ? target.staff_roles
            : [target.staff_role ?? 'none'],
        branchId: target.branch,
        branchIds: targetBranchIds,
        departmentIds: target.department_ids ?? [],
        personId: target.person,
        areaId: targetAreaId,
        zoneId: target.zone,
        zoneIds: targetZoneIds,
      },
      targetZoneId,
      targetIsAreaWide,
    }
  }

  if (input.branchId) {
    const zone = await readBranchZone(event, scope.token, input.branchId)
    assertInScope(scope, zone, false, 'branch_out_of_scope')
    // Scope preview: the actor looks through a branch_admin lens narrowed to
    // this branch. The role downgrade is the escalation guard for scope
    // targets — area grants never survive into a branch preview.
    const previewRole = userStaffRoles(actor).some(
      (role) => role === 'super_admin' || role === 'area_admin' || role === 'zone_admin',
    )
      ? ('branch_admin' as const)
      : ('none' as const)
    const user: PortalUser = {
      id: actor.id,
      email: actor.email,
      firstName: actor.firstName,
      staffRole: previewRole,
      branchId: input.branchId,
      branchIds: [input.branchId],
      departmentIds: [],
      personId: actor.personId,
      areaId: null,
      zoneId: zone,
      zoneIds: zone ? [zone] : [],
    }
    const branchName = await directusFetch<{ data: { name: string } | null }>(
      event,
      `/items/branches/${input.branchId}`,
      { accessToken: scope.token, query: { fields: 'name' } },
    )
      .then((r) => r.data?.name ?? null)
      .catch(() => null)
    return {
      kind: 'branch',
      id: input.branchId,
      targetLabel: branchName ?? undefined,
      user,
      targetZoneId: zone,
      targetIsAreaWide: false,
    }
  }

  const zoneId = input.zoneId!
  assertInScope(scope, zoneId, false, 'zone_out_of_scope')
  const previewRole = userStaffRoles(actor).some(
    (role) => role === 'super_admin' || role === 'area_admin',
  )
    ? ('zone_admin' as const)
    : userStaffRoles(actor).includes('zone_admin')
      ? ('zone_admin' as const)
      : ('none' as const)
  const user: PortalUser = {
    id: actor.id,
    email: actor.email,
    firstName: actor.firstName,
    staffRole: previewRole,
    branchId: null,
    branchIds: [],
    departmentIds: [],
    personId: actor.personId,
    areaId: null,
    zoneId,
    zoneIds: [zoneId],
  }
  const zoneName = await directusFetch<{ data: { name: string } | null }>(
    event,
    `/items/zones/${zoneId}`,
    { accessToken: scope.token, query: { fields: 'name' } },
  )
    .then((r) => r.data?.name ?? null)
    .catch(() => null)
  return {
    kind: 'zone',
    id: zoneId,
    user,
    targetZoneId: zoneId,
    targetIsAreaWide: false,
    targetLabel: zoneName ?? undefined,
  }
}

function assertInScope(
  scope: PortalScope,
  targetZoneId: string | null,
  targetIsAreaWide: boolean,
  code: 'user_out_of_scope' | 'branch_out_of_scope' | 'zone_out_of_scope',
): void {
  if (scope.isArea) return
  if (!scope.roles.includes('zone_admin')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot impersonate',
      data: { code: 'impersonation_forbidden' },
    })
  }
  if (targetIsAreaWide || !targetZoneId || !scope.zoneIds.includes(targetZoneId)) {
    const what =
      code === 'zone_out_of_scope'
        ? 'zone'
        : code === 'branch_out_of_scope'
          ? 'branch'
          : 'user'
    throw createError({
      statusCode: 403,
      statusMessage: `That ${what} is outside your zone scope`,
      data: { code },
    })
  }
}

/** Every start writes its audit row; a missing store fails the start (503), never silently. */
export async function writeImpersonationAudit(
  event: H3Event,
  scope: PortalScope,
  row: {
    actor: string
    target_user: string | null
    target_branch: string | null
    target_zone: string | null
    action: 'started' | 'stopped'
    reason: string
  },
): Promise<void> {
  try {
    await createItem(event, scope, IMPERSONATION_AUDIT_COLLECTION, row)
  } catch (error) {
    if (error instanceof DirectusAuthError) {
      throw createError({
        statusCode: 403,
        statusMessage: 'The impersonation log refused this write — sign in again',
        data: { code: 'impersonation_log_forbidden' },
      })
    }
    throwStoreUnavailable(error, 'impersonation_log', '0037')
  }
}

/**
 * Server-token audit write for the exit path (AFC-692).
 *
 * The exit route no longer holds a trustworthy actor `PortalScope`: the
 * sealed session at exit time is the narrowed preview, so `getPortalScope`
 * returns the preview's branches/zones, not the actor's. Building a fake
 * scope (`isArea: true`, empty token) to satisfy the `PortalScope` shape
 * bypassed the token fallback in `directusFetch` (empty string is not
 * nullish, so the server token was skipped and the write went out
 * unauthenticated). Write with the configured server token explicitly
 * instead — the audit row is a system write, not an actor-scoped read.
 */
export async function writeImpersonationAuditAsServer(
  event: H3Event,
  row: {
    actor: string
    target_user: string | null
    target_branch: string | null
    target_zone: string | null
    action: 'started' | 'stopped'
    reason: string
  },
): Promise<void> {
  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  if (!serverToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'No Directus token is configured for portal reads',
      data: { code: 'directus_not_configured' },
    })
  }
  try {
    await directusFetch(event, `/items/${IMPERSONATION_AUDIT_COLLECTION}`, {
      method: 'POST',
      accessToken: serverToken,
      body: row,
    })
  } catch (error) {
    if (error instanceof DirectusAuthError) {
      throw createError({
        statusCode: 403,
        statusMessage: 'The impersonation log refused this write — sign in again',
        data: { code: 'impersonation_log_forbidden' },
      })
    }
    throwStoreUnavailable(error, 'impersonation_log', '0037')
  }
}

/**
 * Re-read the actor's live user row on exit (AFC-692).
 *
 * The `impersonatedBy` claim carries identity only, and `getPortalScope` at
 * exit time resolves the *preview* session — restoring from that scope
 * narrows a multi-zone actor to the previewed zone until re-login
 * (fail-closed, but wrong). Read the actor row with the preserved outer
 * token so exit restores full branch/zone grants. Callers treat any throw
 * as "scope unknown" and restore a minimal identity (fail-closed, forcing
 * re-login to rehydrate) while still letting the exit succeed.
 */
export async function readActorPortalUser(
  event: H3Event,
  token: string,
  actorId: string,
): Promise<PortalUser> {
  const row = await readTargetUser(event, token, actorId)
  const branchIds = [
    ...new Set(
      [row.branch, ...(row.branch_ids ?? [])].filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      ),
    ),
  ]
  const zoneIds = [
    ...new Set(
      [row.zone, ...(row.zone_ids ?? [])].filter(
        (v): v is string => typeof v === 'string' && v.length > 0,
      ),
    ),
  ]
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    staffRole: row.staff_role ?? 'none',
    staffRoles:
      Array.isArray(row.staff_roles) && row.staff_roles.length > 0
        ? row.staff_roles
        : [row.staff_role ?? 'none'],
    branchId: row.branch,
    branchIds,
    departmentIds: row.department_ids ?? [],
    personId: row.person,
    areaId: row.area,
    zoneId: row.zone,
    zoneIds,
  }
}

export function buildImpersonatedSession(
  actorSession: AuthSession,
  effectiveUser: PortalUser,
  claim: Omit<ImpersonatedBy, 'expiresAt'>,
  nowMs = Date.now(),
): { session: AuthSession; claim: ImpersonatedBy } {
  const expiresAt = impersonationExpiry(nowMs, actorSession.expiresAt)
  const full: ImpersonatedBy = { ...claim, expiresAt }
  return {
    session: { user: effectiveUser, issuedAt: new Date(nowMs).toISOString(), expiresAt },
    claim: full,
  }
}
