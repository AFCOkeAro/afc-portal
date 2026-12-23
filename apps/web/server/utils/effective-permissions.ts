import type { H3Event } from 'h3'
import {
  ACCESS_SECTIONS,
  isMemberOnlyStaffRoles,
  sectionsForCollection,
  userStaffRoles,
  type Grant,
  type PermissionAction,
  type StaffRole,
} from '@afc/shared'
import { grantsForRole, hiddenFieldsForRoles } from '@afc/shared/role-matrix'
import {
  applyOverrides,
  canonicalPortalRoles,
  customGrantsForRole,
  isBuiltInRole,
  overridesForRole,
  type RoleOverride,
} from './custom-grants'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import {
  isPermissionExceptionActive,
  loadUserPermissionExceptions,
  type PermissionExceptionRow,
} from './permission-exceptions'
import { resolveLiveUserScope, scopeHasValues } from './person-scope'
import { resolvePositionalAccess } from './position-modules'
import { sectionAllowedForRoles } from './section-access'
import { visibleNavigationSections } from '../../utils/navigation'

/**
 * Effective access preview for one account (batch 59).
 *
 * Rebuilds the same union the signed-in session sees: role matrix/custom
 * roles, role overrides, positional module grants, temporary user exceptions,
 * section gates, scope and the resulting sidebar menu. Read-only: this module
 * only reads Directus and never impersonates or writes as the target user.
 */
export interface EffectiveUserRow {
  id: string
  email: string | null
  first_name?: string | null
  last_name?: string | null
  staff_role: string | null
  staff_roles?: string[] | null
  status?: string | null
  role?: string | null
  branch: string | null
  branch_ids?: string[] | null
  zone: string | null
  zone_ids?: string[] | null
  area: string | null
  person?: string | null
  member_person?: string | null
}

export interface EffectivePreview {
  user: {
    id: string
    email: string | null
    name: string
    status: string | null
  }
  roles: string[]
  primary_role: string
  scope: {
    is_area: boolean
    branch_ids: string[]
    zone_ids: string[]
    area_id: string | null
    branch_names: string[]
    zone_names: string[]
    area_name: string | null
  }
  scoped: boolean
  positional_only: boolean
  hidden_fields: Record<string, string[]>
  sections: Array<{
    key: string
    label: string
    allowed: boolean
    collections: string[]
  }>
  menu: Array<{
    key: string
    label: string
    to: string
    icon: string
    items: Array<{ label: string; to: string }>
  }>
  grants: Array<{
    collection: string
    action: string
    sources: string[]
  }>
  exceptions: Array<{
    id: string
    collection: string
    action: string
    effect: 'grant' | 'revoke'
    reason: string
    expires_at: string
    created_at: string
    revoked_at: string | null
    revoked_by: string | null
    created_by: string | null
    active: boolean
  }>
}

async function namesFor(
  event: H3Event,
  token: string,
  collection: 'branches' | 'zones' | 'areas',
  ids: string[],
): Promise<string[]> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length === 0) return []
  const names = await Promise.all(
    unique.map(async (id) => {
      const res = await directusFetch<{ data: { name?: string | null } | null }>(
        event,
        `/items/${collection}/${encodeURIComponent(id)}`,
        { accessToken: token, query: { fields: 'name' } },
      ).catch(() => null)
      return res?.data?.name ? String(res.data.name) : id
    }),
  )
  return names
}

function displayName(row: EffectiveUserRow): string {
  const full = [row.first_name, row.last_name]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(' ')
  return full || row.email || 'Unnamed user'
}

export async function resolveEffectivePermissionsForUser(
  event: H3Event,
  userId: string,
  adminToken?: string,
): Promise<EffectivePreview> {
  const token = adminToken ?? (await directusAdminToken(event))
  const userRes = await directusFetch<{ data: EffectiveUserRow | null }>(
    event,
    `/users/${encodeURIComponent(userId)}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,email,first_name,last_name,staff_role,staff_roles,status,role,branch,branch_ids,zone,zone_ids,area,person,member_person',
      },
    },
  ).catch(() => null)
  const row = userRes?.data
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'User not found',
      data: { code: 'not_found' },
    })
  }

  const rawRoles = userStaffRoles({
    staffRole: row.staff_role ?? 'none',
    staffRoles: row.staff_roles ?? undefined,
  })
  const roles = canonicalPortalRoles(rawRoles.map(String))
  const primaryRole =
    canonicalPortalRoles([String(row.staff_role ?? roles[0] ?? 'none')])[0] ?? 'none'
  const roleStrings = roles.map(String)
  const isArea = roleStrings.includes('area_admin') || roleStrings.includes('super_admin')
  const personId = row.person ?? row.member_person ?? null
  const liveScope = await resolveLiveUserScope(event, {
    id: row.id,
    personId,
    branchId: row.branch ?? null,
    branchIds: Array.isArray(row.branch_ids) ? row.branch_ids : [],
    zoneId: row.zone ?? null,
    zoneIds: Array.isArray(row.zone_ids) ? row.zone_ids : [],
    areaId: row.area ?? null,
  }).catch(() => ({
    branchId: row.branch ?? null,
    branchIds: row.branch ? [row.branch] : [],
    zoneId: row.zone ?? null,
    zoneIds: row.zone ? [row.zone] : [],
    areaId: row.area ?? null,
    personId,
  }))
  const positional = personId
    ? await resolvePositionalAccess(event, token, personId).catch(() => null)
    : null

  const merged = new Map<string, { grant: Grant; sources: Set<string> }>()
  const addGrant = (grant: Grant, source: string): void => {
    const key = `${grant.collection}:${grant.action}`
    const found = merged.get(key)
    if (found) found.sources.add(source)
    else merged.set(key, { grant: { ...grant }, sources: new Set([source]) })
  }
  const allOverrides: RoleOverride[] = []
  const customGrantsAll: Grant[] = []

  for (const role of roles) {
    if (String(role) === 'none') continue
    const roleOverrides = await overridesForRole(event, String(role)).catch(() => [])
    allOverrides.push(...roleOverrides)
    let roleGrants: Grant[]
    if (isBuiltInRole(String(role))) {
      roleGrants = applyOverrides(grantsForRole(role), roleOverrides)
    } else {
      const custom = await customGrantsForRole(event, String(role)).catch(() => [])
      customGrantsAll.push(...custom)
      roleGrants = applyOverrides(custom, roleOverrides)
    }
    for (const grant of roleGrants) {
      addGrant(
        grant,
        grant.note?.includes('override')
          ? 'role override'
          : isBuiltInRole(String(role))
            ? 'role profile'
            : 'custom role',
      )
    }
  }
  for (const grant of positional?.grants ?? []) {
    customGrantsAll.push(grant)
    addGrant(grant, 'positional role')
  }

  const exceptionRows = await loadUserPermissionExceptions(event, row.id, {
    includeInactive: true,
    token,
  })
  const activeExceptionRows = exceptionRows.filter((exception) =>
    isPermissionExceptionActive(exception),
  )
  const exceptionRevokes = new Set(
    activeExceptionRows
      .filter((exception) => exception.effect === 'revoke')
      .map((exception) => `${exception.collection}:${exception.action}`),
  )
  for (const key of exceptionRevokes) merged.delete(key)
  for (const exception of activeExceptionRows) {
    if (exception.effect !== 'grant') continue
    const key = `${exception.collection}:${exception.action}`
    if (exceptionRevokes.has(key)) continue
    addGrant(
      {
        collection: exception.collection as Grant['collection'],
        action: exception.action as PermissionAction,
        scope: 'all',
        note: 'temporary user exception',
      },
      'temporary exception',
    )
  }

  const sections: Record<string, boolean> = {}
  for (const section of ACCESS_SECTIONS) {
    sections[section.key] = sectionAllowedForRoles(
      section.key,
      roleStrings,
      allOverrides,
      { customGrants: customGrantsAll },
    )
  }
  const positionalOnly = isMemberOnlyStaffRoles(roleStrings) && Boolean(personId)
  const scoped = isArea || scopeHasValues(liveScope) || Boolean(positional?.grants.length)
  const sectionAllows = (collection: string): boolean =>
    sectionsForCollection(collection).every((key) => sections[key] !== false)

  const grantedEntries =
    scoped || positionalOnly
      ? [...merged.entries()]
          .filter(([, value]) => sectionAllows(value.grant.collection))
          .sort((a, b) => {
            const byCollection = a[1].grant.collection.localeCompare(
              b[1].grant.collection,
            )
            if (byCollection !== 0) return byCollection
            return a[1].grant.action.localeCompare(b[1].grant.action)
          })
      : []
  const grantedKeys = new Set(grantedEntries.map(([key]) => key))
  const menu = visibleNavigationSections((collection, action) =>
    grantedKeys.has(`${String(collection)}:${String(action)}`),
  ).map((section) => ({
    key: section.key,
    label: section.label,
    to: section.to,
    icon: section.icon,
    items: section.items.map((item) => ({ label: item.label, to: item.to })),
  }))
  const branchIds =
    liveScope.branchIds.length > 0
      ? liveScope.branchIds
      : liveScope.branchId
        ? [liveScope.branchId]
        : []
  const zoneIds =
    liveScope.zoneIds.length > 0
      ? liveScope.zoneIds
      : liveScope.zoneId
        ? [liveScope.zoneId]
        : []
  const [branchNames, zoneNames, areaNames] = await Promise.all([
    namesFor(event, token, 'branches', branchIds),
    namesFor(event, token, 'zones', zoneIds),
    namesFor(event, token, 'areas', liveScope.areaId ? [liveScope.areaId] : []),
  ])

  return {
    user: {
      id: row.id,
      email: row.email ?? null,
      name: displayName(row),
      status: row.status ?? null,
    },
    roles: roleStrings,
    primary_role: String(primaryRole),
    scope: {
      is_area: isArea,
      branch_ids: branchIds,
      zone_ids: zoneIds,
      area_id: liveScope.areaId ?? null,
      branch_names: branchNames,
      zone_names: zoneNames,
      area_name: areaNames[0] ?? null,
    },
    scoped,
    positional_only: positionalOnly,
    hidden_fields: hiddenFieldsForRoles(roles as StaffRole[]),
    sections: ACCESS_SECTIONS.map((section) => ({
      key: section.key,
      label: section.label,
      allowed: sections[section.key] !== false,
      collections: [...section.collections],
    })),
    menu,
    grants: grantedEntries.map(([, value]) => ({
      collection: value.grant.collection,
      action: value.grant.action,
      sources: [...value.sources],
    })),
    exceptions: exceptionRows.map((exception: PermissionExceptionRow) => ({
      id: exception.id,
      collection: exception.collection,
      action: String(exception.action),
      effect: exception.effect,
      reason: exception.reason,
      expires_at: exception.expires_at,
      created_at: exception.created_at,
      revoked_at: exception.revoked_at,
      revoked_by: exception.revoked_by,
      created_by: exception.created_by,
      active: isPermissionExceptionActive(exception),
    })),
  }
}
