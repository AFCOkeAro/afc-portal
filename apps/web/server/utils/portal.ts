import type { H3Event } from 'h3'
import type { AuthSession, Grant, PermissionAction, StaffRole } from '@afc/shared'
import {
  isMemberOnlyStaffRoles,
  sectionsForCollection,
  toProperName,
  userStaffRoles,
} from '@afc/shared'
import { grantsForRoles, hiddenFieldsForRoles } from '@afc/shared/role-matrix'
import { DirectusAuthError, directusFetch } from './directus'
import {
  canonicalPortalRoles,
  customGrantsForRole,
  overridesForRole,
  type RoleOverride,
} from './custom-grants'
import { sectionAllowedForRoles } from './section-access'
import { STUB_ACCESS_TOKEN, requireSession } from './session'
import {
  resolveLiveUserScope,
  resolvePersonScopeHints,
  scopeHasValues,
} from './person-scope'
import { resolvePositionalAccess, type PositionalAccess } from './position-modules'
import {
  exceptionsAsOverrides,
  loadUserPermissionExceptions,
} from './permission-exceptions'

/**
 * Branch-scoped access helpers for the staff-facing portal routes.
 *
 * The Directus policy is still the only authoritative control (data-model §9).
 * These helpers repeat the scope in the query so a route returns the right rows
 * even while the staging project has no policy installed yet, and so the UI can
 * be exercised end-to-end before the policy swap. The `hiddenFields` list comes
 * from the shared role matrix for the same reason: it is the UI contract, not a
 * substitute for the policy.
 */

export interface PortalScope {
  session: AuthSession
  /** Primary/highest role (compatibility; use roles for multi-role checks). */
  role: StaffRole
  /** All assigned staff roles, unioned for permission checks. */
  roles: StaffRole[]
  isArea: boolean
  branchIds: string[]
  /**
   * Hierarchy scopes (AFC-461a, data-model-expansion §8.5). `areaId` is the
   * user's area; `zoneIds` is the union of the explicit single/multi zone
   * grants. Empty `zoneIds` with non-empty `branchIds` means "derive zones
   * from branches when a zone filter is needed" (see `scopeZoneIds`), never
   * "see all zones".
   */
  areaId: string | null
  zoneIds: string[]
  hiddenFields: Record<string, string[]>
  token: string
  /**
   * Grants for custom (non-built-in) staff roles, resolved from the role's
   * Directus permissions (AFC-669). Empty for built-in roles, which resolve
   * through the code matrix. Row scoping still comes from branchIds/zoneIds.
   */
  customGrants: Grant[]
  /**
   * Super-admin matrix deltas for this staff role (AFC-836). Consulted by
   * can() with deny-wins: a revoke refuses even when the matrix or a stored
   * grant would allow, and a grant allows where neither otherwise does.
   */
  overrides: RoleOverride[]
  /** Role-module access resolved from youth/department/group positions. */
  positionalAccess: PositionalAccess | null
  /**
   * True for member / No Access accounts linked to a person record. Their
   * portal access is limited to the configured positional modules and the
   * exact departments/groups assigned to them.
   */
  positionalOnly: boolean
}

type Filter = Record<string, unknown>

export async function getPortalScope(
  event: H3Event,
  options: { audience?: 'finance' } = {},
): Promise<PortalScope> {
  const { session, accessToken, impersonatedBy } = await requireSession(event)
  // An expired preview never serves scoped rows: force the caller to exit and
  // start again. The outer session expiry is enforced by the cookie lifetime;
  // the preview TTL is enforced here, on every scoped read.
  if (impersonatedBy && new Date(impersonatedBy.expiresAt).getTime() <= Date.now()) {
    throw createError({
      statusCode: 401,
      statusMessage: 'The impersonation preview expired — start it again',
      data: { code: 'impersonation_expired' },
    })
  }
  const roles = canonicalPortalRoles(userStaffRoles(session.user).map(String))
  const positionalOnly =
    isMemberOnlyStaffRoles(roles.map(String)) && Boolean(session.user.personId)
  const role =
    canonicalPortalRoles([String(session.user.staffRole ?? roles[0] ?? 'none')])[0] ??
    'none'
  const isArea = roles.includes('area_admin') || roles.includes('super_admin')
  let branchIds = [
    ...new Set(
      [session.user.branchId, ...session.user.branchIds].filter(
        (value): value is string => typeof value === 'string' && value.length > 0,
      ),
    ),
  ]
  let areaId =
    typeof session.user.areaId === 'string' && session.user.areaId.length > 0
      ? session.user.areaId
      : null
  let zoneIds = [
    ...new Set(
      [session.user.zoneId, ...(session.user.zoneIds ?? [])].filter(
        (value): value is string => typeof value === 'string' && value.length > 0,
      ),
    ),
  ]

  const config = useRuntimeConfig(event)
  const serverToken = String(config.directusServerToken ?? '')
  // Member / positional-only accounts are provisioned on the No Access Directus
  // role; their session token cannot read portal collections. Positional module
  // grants and department membership checks remain the control, so their reads
  // run on the server token (matching the Telegram bridge and /api/member/me).
  const token = positionalOnly
    ? serverToken
    : accessToken && accessToken !== STUB_ACCESS_TOKEN
      ? accessToken
      : serverToken
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'No Directus token is configured for portal reads',
      data: { code: 'directus_not_configured' },
    })
  }
  const lookupToken = serverToken || token
  const memberOnlySession = roles.every(
    (entry) => String(entry) === 'none' || String(entry) === 'member',
  )
  if (!isArea && memberOnlySession && session.user.personId) {
    const hints = await resolvePersonScopeHints(
      event,
      lookupToken,
      session.user.personId,
    ).catch(() => ({ areaId: null, zoneId: null, branchId: null, level: null }))
    if (hints.branchId) {
      branchIds = [hints.branchId]
      zoneIds = []
      areaId = hints.areaId
    } else if (hints.zoneId) {
      branchIds = []
      zoneIds = [hints.zoneId]
      areaId = hints.areaId
    } else if (hints.areaId) {
      branchIds = []
      zoneIds = []
      areaId = hints.areaId
    }
  }
  const positionalAccess = session.user.personId
    ? await resolvePositionalAccess(event, lookupToken, session.user.personId).catch(
        () => null,
      )
    : null
  // Sessions issued before area scoping, or before an administrator set an
  // area/zone/branch, still get the current scope: read the live user row and
  // fall back to leadership/youth-officer placement for the linked person.
  if (!isArea && branchIds.length === 0 && zoneIds.length === 0 && !areaId) {
    const live = await resolveLiveUserScope(event, session.user).catch(() => null)
    if (live && scopeHasValues(live)) {
      branchIds = live.branchIds
      zoneIds = live.zoneIds
      areaId = live.areaId
      if (live.branchId && !branchIds.includes(live.branchId)) {
        branchIds.push(live.branchId)
      }
      if (live.zoneId && !zoneIds.includes(live.zoneId)) {
        zoneIds.push(live.zoneId)
      }
    }
  }

  // A zone grant is a hierarchy scope, not a single branch (data-model-
  // expansion §8.5/§11). Expand every granted zone to its branches and merge
  // them with any home-branch scope, so branch-row collections (people,
  // youth profiles, tasks…) include every branch under the zone. Previously
  // this only ran when branchIds was empty, so a zone added while a home
  // branch remained linked returned only the zone's own rows.
  if (!isArea && zoneIds.length > 0) {
    const rows = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/branches',
      {
        accessToken: lookupToken,
        query: {
          fields: 'id',
          limit: -1,
          filter: { zone: { _in: zoneIds } },
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    for (const row of rows.data) {
      const id = String(row.id)
      if (!branchIds.includes(id)) branchIds.push(id)
    }
  }

  // An area-scoped custom/module role (area youth officer, area module
  // manager) holds an area id without the area_admin role. Expand it to the
  // area's branches so every branch-scoped helper works and the account sees
  // its area rather than failing as unscoped.
  if (!isArea && branchIds.length === 0 && zoneIds.length === 0 && areaId) {
    const areaBranches = await directusFetch<{
      data: Array<{ id: string }>
    }>(event, '/items/branches', {
      accessToken: lookupToken,
      query: { fields: 'id', limit: -1, filter: { area: { _eq: areaId } } },
    }).catch(() => ({ data: [] as Array<{ id: string }> }))
    branchIds.push(...areaBranches.data.map((row) => row.id))
  }

  // data-model §9 rule 5, extended to hierarchy scopes (data-model-expansion
  // §10: "Fail-closed — a user with no scope values sees nothing"). No branch
  // and no zone and no area grant means the account sees nothing. Failing here
  // with an explanation is safer than returning an empty list that looks like
  // a working page.
  if (!isArea && branchIds.length === 0 && zoneIds.length === 0 && !areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your account has no branch, zone or area scope',
      data: { code: 'unscoped_session' },
    })
  }

  const customGrants: Grant[] = []
  const overrides: RoleOverride[] = []
  for (const entry of roles) {
    const roleString = String(entry)
    const custom = await customGrantsForRole(event, roleString).catch(() => [] as Grant[])
    if (custom.length > 0) customGrants.push(...custom)
    const roleOverrides = await overridesForRole(event, roleString).catch(
      () => [] as RoleOverride[],
    )
    if (roleOverrides.length > 0) overrides.push(...roleOverrides)
  }
  if (positionalAccess?.grants.length) customGrants.push(...positionalAccess.grants)
  // Temporary per-user exceptions sit on the same deny-wins override layer as
  // role deltas: revokes refuse even where a role grants, grants allow where
  // no role does. Scope filtering below is unchanged.
  if (session.user.id) {
    const userExceptions = await loadUserPermissionExceptions(
      event,
      session.user.id,
    ).catch(() => [])
    if (userExceptions.length > 0)
      overrides.push(...exceptionsAsOverrides(userExceptions))
  }
  const resolvedScope: PortalScope = {
    session,
    role,
    roles,
    isArea,
    branchIds,
    areaId,
    zoneIds,
    hiddenFields: hiddenFieldsForRoles(roles),
    token,
    customGrants,
    overrides,
    positionalAccess,
    positionalOnly,
  }
  if (options.audience === 'finance') {
    return applyFinanceAudienceScope(event, resolvedScope, lookupToken)
  }
  return resolvedScope
}

/**
 * A positional Treasurer's Finance scope follows the Treasurer appointment(s)
 * only. Other appointments on the same person (WCS, secretary, etc.) must not
 * widen Finance to a whole area; conversely a zonal Treasurer must not lose
 * Finance access just because they also hold an area-level non-finance role.
 */
async function applyFinanceAudienceScope(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<PortalScope> {
  const assignments = scope.positionalAccess?.treasurerScopes ?? []
  if (!scope.positionalOnly || assignments.length === 0) return scope
  const branchIds = new Set<string>()
  const zoneIds = new Set<string>()
  const areaIds = new Set<string>()
  for (const assignment of assignments) {
    if (assignment.scope_type === 'branch' && assignment.branch) {
      branchIds.add(assignment.branch)
    } else if (assignment.scope_type === 'zone' && assignment.zone) {
      zoneIds.add(assignment.zone)
    } else if (assignment.scope_type === 'area' && assignment.area) {
      areaIds.add(assignment.area)
    }
  }
  let branchRows: Array<{ id: string; zone?: string | null; area?: string | null }> = []
  if (branchIds.size > 0 || zoneIds.size > 0 || areaIds.size > 0) {
    const rows = await directusFetch<{
      data: Array<{ id: string; zone?: string | null; area?: string | null }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,zone,area', limit: -1 },
    }).catch(() => ({
      data: [] as Array<{ id: string; zone?: string | null; area?: string | null }>,
    }))
    branchRows = rows.data ?? []
  }
  for (const row of branchRows) {
    const id = String(row.id)
    const zone = row.zone ? String(row.zone) : ''
    const area = row.area ? String(row.area) : ''
    if (zoneIds.has(zone) || areaIds.has(area)) branchIds.add(id)
  }
  if (areaIds.size > 0) {
    for (const row of branchRows) {
      if (row.area && areaIds.has(String(row.area)) && row.zone) {
        zoneIds.add(String(row.zone))
      }
    }
  }
  let areaId = [...areaIds][0] ?? null
  if (!areaId) {
    const scopedRow =
      branchRows.find((row) => branchIds.has(String(row.id)) && row.area) ??
      branchRows.find((row) => row.zone && zoneIds.has(String(row.zone)) && row.area)
    if (scopedRow?.area) areaId = String(scopedRow.area)
  }
  return {
    ...scope,
    branchIds: [...branchIds],
    zoneIds: [...zoneIds],
    areaId,
    isArea: areaIds.size > 0,
  }
}

/**
 * Group-level section visibility for a scope (board request Dec 2026).
 * Explicit revoke wins; explicit grant restores a section denied by default;
 * otherwise the role defaults in section-access.ts apply.
 */
export function canSection(scope: PortalScope, sectionKey: string): boolean {
  return sectionAllowedForRoles(sectionKey, scope.roles, scope.overrides, {
    customGrants: scope.customGrants,
  })
}

function collectionAllowedBySections(scope: PortalScope, collection: string): boolean {
  const sections = sectionsForCollection(collection)
  if (sections.length === 0) return true
  return sections.every((sectionKey) => canSection(scope, sectionKey))
}

export function requireSection(scope: PortalScope, sectionKey: string): void {
  if (canSection(scope, sectionKey)) return
  throw createError({
    statusCode: 403,
    statusMessage: `Your role cannot view the ${sectionKey} section`,
    data: { code: 'section_forbidden', section: sectionKey },
  })
}

/**
 * Matrix rows scoped public_only / allowlisted_fields describe what an
 * anonymous public visitor may do through the public routes. They are not
 * portal capabilities: a member / No Access account holding role `none`
 * must not inherit events, tasks, announcements, celebrations, marriage or
 * public-registration grants inside the staff portal or Telegram.
 */
function isPortalCapabilityGrant(grant: Grant): boolean {
  return grant.scope !== 'public_only' && grant.scope !== 'allowlisted_fields'
}

export function canIgnoringSections(
  scope: PortalScope,
  collection: string,
  action: PermissionAction,
): boolean {
  const matching = scope.overrides.filter(
    (entry) => entry.collection === collection && entry.action === action,
  )
  // Deny wins across every override source (role deltas and temporary user
  // exceptions): an explicit revoke refuses even where the matrix allows.
  if (matching.some((entry) => entry.effect === 'revoke')) return false
  if (
    grantsForRoles(scope.roles?.length ? scope.roles : [scope.role])
      .filter(isPortalCapabilityGrant)
      .some((grant) => grant.collection === collection && grant.action === action)
  )
    return true
  if (
    scope.customGrants
      .filter(isPortalCapabilityGrant)
      .some((grant) => grant.collection === collection && grant.action === action)
  )
    return true
  return matching.some((entry) => entry.effect === 'grant')
}

export function can(
  scope: PortalScope,
  collection: string,
  action: PermissionAction,
): boolean {
  // A denied group hides every collection it owns, even where the matrix
  // or a collection override would otherwise allow it.
  if (!collectionAllowedBySections(scope, collection)) return false
  return canIgnoringSections(scope, collection, action)
}

export function requireCan(
  scope: PortalScope,
  collection: string,
  action: PermissionAction,
): void {
  if (can(scope, collection, action)) return
  throw createError({
    statusCode: 403,
    statusMessage: `Your role cannot ${action} ${collection}`,
    data: { code: 'forbidden' },
  })
}

/**
 * Reject a branch outside the caller's scope, and default a branch user to their
 * own branch. Area staff may leave `branch` unset for area-wide rows.
 */
export function resolveBranch(
  scope: PortalScope,
  requested: string | null | undefined,
  options: { allowAreaWide?: boolean } = {},
): string | null {
  if (requested) {
    if (!scope.isArea && !scope.branchIds.includes(requested)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    return requested
  }
  if (scope.isArea) {
    if (options.allowAreaWide) return null
    return null
  }
  return scope.branchIds[0] ?? null
}

export function scopeFilter(scope: PortalScope, field = 'branch'): Filter {
  if (scope.isArea) return {}
  return { [field]: { _in: scope.branchIds } }
}

/**
 * Staff department leaders are matrix-scoped to their own assigned
 * departments (`department_ids`) for people reads/edits. Returns null for
 * every other role so callers leave existing branch scoping untouched.
 */
export async function departmentLeaderPersonIds(
  event: H3Event,
  scope: PortalScope,
): Promise<string[] | null> {
  if (
    scope.positionalOnly ||
    scope.isArea ||
    !scope.roles.includes('department_leader')
  ) {
    return null
  }
  const departmentIds = [
    ...new Set(
      (scope.session.user.departmentIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      ),
    ),
  ]
  if (departmentIds.length === 0) return []
  const rows = await directusFetch<{ data: Array<{ people?: string | null }> }>(
    event,
    '/items/people_departments',
    {
      accessToken: scope.token,
      query: {
        filter: {
          _and: [{ departments: { _in: departmentIds } }, { status: { _eq: 'active' } }],
        },
        fields: 'people',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ people?: string | null }> }))
  return [
    ...new Set(
      rows.data.map((row) => String(row.people ?? '')).filter((id) => id.length > 0),
    ),
  ]
}

export function personIdFilter(ids: string[] | null): Filter | undefined {
  if (ids === null) return undefined
  return ids.length > 0
    ? { id: { _in: ids } }
    : { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
}

/** Staff department-leader task scope: assigned to self or a department member. */
export async function departmentLeaderTaskScopeFilter(
  event: H3Event,
  scope: PortalScope,
): Promise<Filter | undefined> {
  if (
    scope.positionalOnly ||
    scope.isArea ||
    !scope.roles.includes('department_leader')
  ) {
    return undefined
  }
  const ids = (await departmentLeaderPersonIds(event, scope)) ?? []
  const or: Filter[] = [
    { assignee_user: { _eq: scope.session.user.id } },
    { created_by: { _eq: scope.session.user.id } },
  ]
  if (ids.length > 0) or.push({ assignee_person: { _in: ids } })
  return { _or: or }
}

/** Staff department-leader visitor scope: linked to self or a department member. */
export async function departmentLeaderVisitorScopeFilter(
  event: H3Event,
  scope: PortalScope,
): Promise<Filter | undefined> {
  if (
    scope.positionalOnly ||
    scope.isArea ||
    !scope.roles.includes('department_leader')
  ) {
    return undefined
  }
  const ids = (await departmentLeaderPersonIds(event, scope)) ?? []
  const people = [
    ...new Set(
      [
        ...ids,
        ...(scope.session.user.personId ? [scope.session.user.personId] : []),
      ].filter(Boolean),
    ),
  ]
  if (people.length === 0) {
    return { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
  }
  return {
    _or: [
      { person: { _in: people } },
      { follow_up_owner: { _in: people } },
      { invited_by: { _in: people } },
    ],
  }
}

/**
 * Zone-level enforcement for collections that carry a `zone` denorm
 * (branches, bible_study_centres, attendance_sessions — data-model-expansion
 * §10 filter building blocks). Area staff see everything; explicit zone
 * grants filter on `zone`; branch-only staff are narrowed to their own rows
 * by the caller (their zone set is derived, see `scopeZoneIds`), so this
 * returns no zone predicate for them rather than inventing one.
 */
export function zoneScopeFilter(scope: PortalScope, field = 'zone'): Filter {
  if (scope.isArea) return {}
  if (scope.zoneIds.length > 0) return { [field]: { _in: scope.zoneIds } }
  return {}
}

/**
 * Scope predicate for the `branches` collection itself. A branch row has no
 * `branch` field, so the generic `scopeFilter` does not apply: area staff see
 * all rows, zone staff see their zones' rows, branch staff see their own rows.
 */
export function branchCollectionScope(scope: PortalScope): Filter {
  if (scope.isArea) return {}
  if (scope.zoneIds.length > 0) return { zone: { _in: scope.zoneIds } }
  return { id: { _in: scope.branchIds } }
}

/**
 * The zone set a non-area session may see. Explicit grants win; otherwise the
 * zones are derived from the session's branches (one Directus read of
 * `branches` for those ids). Returns [] only when neither exists, which
 * `getPortalScope` already rejects — an empty return here is fail-closed.
 */
export async function scopeZoneIds(
  event: H3Event,
  scope: PortalScope,
): Promise<string[]> {
  if (scope.isArea) return []
  if (scope.zoneIds.length > 0) return scope.zoneIds
  if (scope.branchIds.length === 0) return []
  const rows = await directusFetch<{ data: Array<{ zone: string | null }> }>(
    event,
    '/items/branches',
    {
      accessToken: scope.token,
      query: {
        fields: 'zone',
        limit: -1,
        filter: { id: { _in: scope.branchIds } },
      },
    },
  )
  return [
    ...new Set(
      rows.data
        .map((row) => row.zone)
        .filter((z): z is string => typeof z === 'string' && z.length > 0),
    ),
  ]
}

/**
 * Reject a requested zone outside the caller's scope. Area staff may request
 * any zone. Anything else outside the visible set is a 403 (fail-closed);
 * callers additionally intersect the requested value with the scope predicate,
 * so a scope that cannot be enumerated still returns empty, never foreign rows.
 */
/**
 * Resolve a zone/area pick to branch ids for collections that carry only a
 * `branch` FK (board Dec 2026 audit). Fail-closed throughout: foreign zone /
 * area ids are 403 via the same gates the dashboard uses; an unreadable
 * register resolves to [] (matches nothing) rather than everything.
 * Returns undefined when neither pick is present.
 */
export async function resolveZoneAreaBranchIds(
  event: H3Event,
  scope: PortalScope,
  zone: string | undefined,
  area: string | undefined,
): Promise<string[] | undefined> {
  if (!zone && !area) return undefined
  requireZoneInScope(scope, zone, await scopeZoneIds(event, scope))
  if (area && !scope.isArea && area !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  try {
    const rows = await directusFetch<{ data: Array<{ id: string | number }> }>(
      event,
      '/items/branches',
      {
        accessToken: scope.token,
        query: {
          fields: 'id',
          limit: -1,
          filter: mergeFilters(
            zone ? { zone: { _eq: zone } } : undefined,
            area ? { area: { _eq: area } } : undefined,
          ),
        },
      },
    )
    return rows.data
      .map((row) => String(row.id))
      .filter((id) => scope.isArea || scope.branchIds.includes(id))
  } catch {
    return []
  }
}

export function requireZoneInScope(
  scope: PortalScope,
  requested: string | null | undefined,
  visibleZoneIds: string[],
): void {
  if (!requested || scope.isArea) return
  if (!visibleZoneIds.includes(requested)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That zone is outside your scope',
      data: { code: 'zone_out_of_scope' },
    })
  }
}

/** Events may be area-wide (branch is null), so a branch user still sees those. */
export function eventScopeFilter(scope: PortalScope): Filter {
  if (scope.isArea) return {}
  return {
    _or: [{ branch: { _in: scope.branchIds } }, { branch: { _null: true } }],
  }
}

/**
 * Departments may live at branch, zone, or area level (AFC-593, migration
 * 0027: branch XOR zone, area-wide when both null). A non-area session sees
 * its own branches' rows plus the levels its grants reach: explicit zone
 * grants open those zones' rows, an explicit area grant opens that area's
 * rows, and fully unscoped rows (branch + zone + area all null) stay visible
 * as the back-compat area-wide grant. No grant for a level means no rows
 * from that level (fail-closed): a branch-only session without a zone grant
 * does not see zone-scoped departments. Out-of-scope ids still never match.
 */
const PASTORAL_DEPARTMENT_MODULES = ['overview', 'members'] as const

function pastoralDepartmentViewer(scope: PortalScope): boolean {
  return Boolean(scope.positionalOnly && scope.positionalAccess?.pastoralDepartmentView)
}

/** Modules assigned to this person for one department/group, or null for staff. */
export function positionalDepartmentModules(
  scope: PortalScope,
  departmentId: string,
): string[] | null {
  if (!scope.positionalOnly) return null
  const assignment = scope.positionalAccess?.departments.find(
    (entry) => entry.id === departmentId,
  )
  const assigned = assignment?.modules ?? []
  if (!pastoralDepartmentViewer(scope)) return assigned
  return [...new Set([...assigned, ...PASTORAL_DEPARTMENT_MODULES])]
}

/** Assigned department/group ids, optionally narrowed to one configured module. */
export function positionalDepartmentIds(
  scope: PortalScope,
  moduleKey?: string,
): string[] | null {
  if (!scope.positionalOnly) return null
  // Pastors read every department/group in their branch scope, not only the
  // ones where they hold a member/leader assignment.
  if (pastoralDepartmentViewer(scope)) return null
  return (scope.positionalAccess?.departments ?? [])
    .filter((entry) => !moduleKey || entry.modules.includes(moduleKey))
    .map((entry) => entry.id)
}

export function positionalDepartmentAllows(
  scope: PortalScope,
  departmentId: string,
  moduleKey?: string,
): boolean {
  if (!scope.positionalOnly) return true
  const modules = positionalDepartmentModules(scope, departmentId) ?? []
  if (modules.length === 0) return false
  return moduleKey ? modules.includes(moduleKey) : true
}

export function requirePositionalDepartmentModule(
  scope: PortalScope,
  departmentId: string,
  moduleKey?: string,
): void {
  if (!scope.positionalOnly) return
  if (positionalDepartmentAllows(scope, departmentId, moduleKey)) return
  throw createError({
    statusCode: 403,
    statusMessage: moduleKey
      ? `Your role does not include the ${moduleKey} module for this department/group`
      : 'This department/group is not assigned to your role',
    data: { code: 'positional_module_forbidden', module: moduleKey ?? null },
  })
}

export function departmentScopeFilter(scope: PortalScope): Filter {
  const positionalIds = positionalDepartmentIds(scope)
  if (positionalIds) {
    return positionalIds.length > 0
      ? { id: { _in: positionalIds } }
      : { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
  }
  if (scope.isArea) return {}
  const or: Filter[] = [{ branch: { _in: scope.branchIds } }]
  if (scope.zoneIds.length > 0) or.push({ zone: { _in: scope.zoneIds } })
  if (scope.areaId) or.push({ area: { _eq: scope.areaId } })
  or.push({
    _and: [
      { branch: { _null: true } },
      { zone: { _null: true } },
      { area: { _null: true } },
    ],
  })
  return { _or: or }
}

export function mergeFilters(...filters: Array<Filter | undefined>): Filter | undefined {
  const active = filters.filter((filter): filter is Filter =>
    Boolean(filter && Object.keys(filter).length > 0),
  )
  if (active.length === 0) return undefined
  if (active.length === 1) return active[0]
  return { _and: active }
}

/**
 * Multi-select query values (board request: multi-pick filter dropdowns).
 *
 * Accepts a single value, a repeated query key (`?branch=a&branch=b`) or a
 * comma-joined list (`?branch=a,b`) and returns the deduped values, or
 * undefined when nothing usable was sent (empty selection = no filter).
 * When `allowed` is given, an unknown value is a 400 with the caller's code
 * (keeps the existing invalid_gender / invalid_age_bucket /
 * invalid_profile_verification contracts instead of silently unfiltering).
 */
export function multiQueryValues(
  value: unknown,
  options: { allowed?: readonly string[]; code?: string; message?: string } = {},
): string[] | undefined {
  const raw = (Array.isArray(value) ? value : [value])
    .flatMap((entry) => String(entry ?? '').split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
  const values = [...new Set(raw)]
  if (values.length === 0) return undefined
  if (options.allowed) {
    const bad = values.find((entry) => !options.allowed!.includes(entry))
    if (bad !== undefined) {
      throw createError({
        statusCode: 400,
        statusMessage: options.message ?? `Invalid filter value: ${bad}`,
        data: { code: options.code ?? 'invalid_filter' },
      })
    }
  }
  return values
}

export function isHidden(scope: PortalScope, collection: string, field: string): boolean {
  return (scope.hiddenFields[collection] ?? []).includes(field)
}

export function visibleFields(
  scope: PortalScope,
  collection: string,
  fields: string[],
): string[] {
  const hidden = new Set(scope.hiddenFields[collection] ?? [])
  return fields.filter((field) => !hidden.has(field))
}

export function stripHidden<T extends Record<string, unknown>>(
  scope: PortalScope,
  collection: string,
  row: T,
): T {
  const hidden = new Set(scope.hiddenFields[collection] ?? [])
  if (hidden.size === 0) return row
  return Object.fromEntries(
    Object.entries(row).filter(([field]) => !hidden.has(field)),
  ) as T
}

export function stripHiddenMany<T extends Record<string, unknown>>(
  scope: PortalScope,
  collection: string,
  rows: T[],
): T[] {
  return rows.map((row) => stripHidden(scope, collection, row))
}

export interface ListOptions {
  filter?: Filter
  fields?: string[]
  sort?: string
  page?: number
  limit?: number
  search?: string
}

export interface ListResult<T> {
  data: T[]
  meta: { total: number; page: number; limit: number }
}

/**
 * Map a Directus read failure to a named, UI-explainable error instead of a
 * bare 500 (AFC-550). A missing collection and a missing read grant both
 * arrive as `DirectusAuthError` (Directus answers unknown collections with
 * 403), so without this the route throws a plain Error and h3 renders 500.
 * Anything else (bad field, unreachable host) is a 503 naming the migration
 * that owns the store, matching the pause-all `pending_migration_*` codes.
 */
export function throwStoreUnavailable(
  error: unknown,
  store: string,
  migration: string,
): never {
  if (error instanceof DirectusAuthError) {
    throw createError({
      statusCode: 403,
      statusMessage: `The ${store} refused this read — sign in again or ask for read access`,
      data: { code: `${store}_forbidden` },
    })
  }
  throw createError({
    statusCode: 503,
    statusMessage: `The ${store} is unavailable (migration ${migration} not applied?)`,
    data: { code: `pending_migration_${migration}`, cause: String(error) },
  })
}

/**
 * Event-scoped registers whose Directus policy does not model their row
 * scope cleanly (event_budgets has no branch/zone column, and several newer
 * event collections were never added to the policies). The portal route is
 * the access control for these: it checks the capability, applies the event
 * scope predicate and requests only the visible fields. Reads and writes run
 * with the server token so the route can serve the register instead of
 * returning a misleading 403 from a policy that cannot express the scope.
 *
 * Collections whose Directus policy does model the rows (events, people,
 * registrations, device credentials) keep the session token.
 */
const SERVER_TOKEN_EVENT_REGISTERS = new Set([
  'event_budgets',
  'event_departmental_returns',
  'event_expenses',
  'event_fund_allocations',
  'event_income',
  'event_resources',
  'event_settlements',
  'event_speakers',
  'expense_categories',
  'finance_account_codes',
  'finance_accounts',
  'finance_weekly_remittances',
  'finance_monthly_statements',
  'finance_budgets',
  'finance_budget_lines',
  'finance_allowances',
  'finance_inflows',
  'finance_expenses',
  'finance_transfers',
  'finance_branch_settings',
  'finance_bank_accounts',
  'weca_return_formulas',
  'task_template_overrides',
  'service_template_overrides',
])

function storeTokenFor(event: H3Event, scope: PortalScope, collection: string): string {
  if (!SERVER_TOKEN_EVENT_REGISTERS.has(collection)) return scope.token
  const config = useRuntimeConfig(event)
  return String(config.directusServerToken ?? '') || scope.token
}

export async function listItems<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  options: ListOptions = {},
): Promise<ListResult<T>> {
  const page = options.page ?? 1
  const limit = options.limit ?? 25
  const query: Record<string, unknown> = {
    limit,
    page,
    meta: 'filter_count',
  }
  if (options.fields?.length) query.fields = options.fields.join(',')
  if (options.sort) query.sort = options.sort
  if (options.search) query.search = options.search
  if (options.filter && Object.keys(options.filter).length > 0) {
    query.filter = options.filter
  }

  // Directus answers 429 with Retry-After when the token bucket empties;
  // chunked collectors (attendance report, CSV export) can trip it on bursty
  // multi-page reads. Reads are idempotent, so back off and retry the same
  // request (4 attempts) instead of surfacing "Too many requests" to staff.
  let response: { data: T[]; meta?: { filter_count?: number; total_count?: number } }
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await directusFetch<{
        data: T[]
        meta?: { filter_count?: number; total_count?: number }
      }>(event, `/items/${collection}`, {
        accessToken: storeTokenFor(event, scope, collection),
        query,
      })
      break
    } catch (cause) {
      const status =
        (cause as { statusCode?: number; status?: number })?.statusCode ??
        (cause as { status?: number })?.status
      if (status !== 429 || attempt >= 4) throw cause
      const retryAfterMs = Number(
        (cause as { data?: { retryAfterMs?: unknown } })?.data?.retryAfterMs,
      )
      const waitMs = Math.min(
        10_000,
        Math.max(1_000, Number.isFinite(retryAfterMs) ? retryAfterMs : 1_000),
      )
      await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
  }

  const total =
    response.meta?.filter_count ?? response.meta?.total_count ?? response.data.length
  return { data: response.data, meta: { total, page, limit } }
}

export async function findScopedItem<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  id: string,
  options: { fields?: string[]; scope?: Filter } = {},
): Promise<T> {
  const filter = mergeFilters({ id: { _eq: id } }, options.scope ?? scopeFilter(scope))
  const result = await listItems<T>(event, scope, collection, {
    filter,
    fields: options.fields,
    limit: 1,
  })
  const row = result.data[0]
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That record was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  return row
}

export async function createItem<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await directusFetch<{ data: T }>(event, `/items/${collection}`, {
    method: 'POST',
    accessToken: storeTokenFor(event, scope, collection),
    body,
  })
  return response.data
}

/**
 * Delete one row by id (AFC-516, ADR-0011): the invite-quota slot release
 * path. Best-effort callers tolerate errors; the one place a DELETE helper
 * lives, next to `createItem`.
 */
export async function deleteItem(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  id: string,
): Promise<void> {
  await directusFetch(event, `/items/${collection}/${id}`, {
    method: 'DELETE',
    accessToken: storeTokenFor(event, scope, collection),
  })
}

export async function updateItem<T>(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  id: string,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await directusFetch<{ data: T }>(event, `/items/${collection}/${id}`, {
    method: 'PATCH',
    accessToken: storeTokenFor(event, scope, collection),
    body,
  })
  return response.data
}

export async function countItems(
  event: H3Event,
  scope: PortalScope,
  collection: string,
  filter?: Filter,
): Promise<number> {
  const result = await listItems<unknown>(event, scope, collection, {
    filter,
    fields: ['id'],
    limit: 1,
  })
  return result.meta.total
}

export async function branchNames(
  event: H3Event,
  scope: PortalScope,
): Promise<Map<string, string>> {
  const response = await directusFetch<{
    data: Array<{ id: string | number; name: string; code: string }>
  }>(event, '/items/branches', {
    accessToken: scope.token,
    query: { limit: -1, fields: 'id,name,code', sort: 'sort,name' },
  })
  return new Map(response.data.map((branch) => [String(branch.id), branch.name]))
}

export function ageFromDob(dateOfBirth: string | null | undefined): number | null {
  if (!dateOfBirth) return null
  const born = new Date(`${dateOfBirth}T00:00:00Z`)
  if (Number.isNaN(born.getTime())) return null
  const today = new Date()
  let age = today.getUTCFullYear() - born.getUTCFullYear()
  const beforeBirthday =
    today.getUTCMonth() < born.getUTCMonth() ||
    (today.getUTCMonth() === born.getUTCMonth() && today.getUTCDate() < born.getUTCDate())
  if (beforeBirthday) age -= 1
  return age
}

export function fullName(
  first: string | null | undefined,
  last: string | null | undefined,
  preferred?: string | null,
): string {
  // Board convention: tables list Surname before first name. Names captured in
  // ALL CAPS are rendered in proper case.
  const cleanLast = last ? toProperName(last) : last
  const cleanFirst = first ? toProperName(first) : first
  const cleanPreferred = preferred ? toProperName(preferred) : preferred
  const base = [cleanLast, cleanFirst].filter(Boolean).join(' ').trim()
  return cleanPreferred ? `${base} (${cleanPreferred})` : base || 'Unnamed'
}

export function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function csvResponse(event: H3Event, filename: string, rows: string[][]): string {
  setHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
  setHeader(event, 'Content-Disposition', `attachment; filename="${filename}"`)
  return rows.map((row) => row.map(csvEscape).join(',')).join('\n')
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

/**
 * Reject a malformed `:id` path param at the boundary (AFC-654). Directus
 * answers a non-UUID `_eq` against a uuid column with a 500 whose message
 * embeds the raw SQL, which must never reach the client. Every uuid-keyed
 * detail route should call this before its first store read.
 */
export function assertUuidParam(
  id: string | undefined,
  resource: string,
  code: string,
): string {
  if (!id || !isUuid(id)) {
    throw createError({
      statusCode: 400,
      statusMessage: `That ${resource} id is not valid`,
      data: { code },
    })
  }
  return id
}

export function throwValidation(
  error: { issues: Array<{ path: (string | number | symbol)[]; message: string }> },
  message = 'Some fields need attention',
): never {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.')
    if (key && !fields[key]) fields[key] = issue.message
  }
  throw createError({
    statusCode: 400,
    statusMessage: message,
    data: { code: 'validation_error', fields },
  })
}
