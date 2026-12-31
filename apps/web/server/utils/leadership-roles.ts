import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import {
  branchCollectionScope,
  findScopedItem,
  requireZoneInScope,
  resolveBranch,
  scopeZoneIds,
} from './portal'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'
import { departmentMatcherForPosition, departmentsForPlacement } from './leadership-sync'

export const YOUTH_LEADER_POSITION_KEY = 'youth_leader'
export const YOUTH_LEADER_OFFICER_ROLES = ['youth_leader', 'youth_head'] as const

export type LeadershipScopeType = 'branch' | 'zone' | 'area'

export interface LeadershipPositionRow {
  id: string
  key: string
  name: string
  notes: string | null
  sort_order: number
  is_active: boolean
}

export interface LeadershipRoleView {
  id: string
  key: string
  name: string
  notes: string | null
  sort_order: number
  appointment_id: string | null
  person: string | null
  person_name: string | null
  assistant_person: string | null
  assistant_person_name: string | null
  acting: boolean
  started_at: string | null
  linked_departments: Array<{ id: string; name: string }>
}

export interface YouthLeaderCandidate {
  id: string
  person: string
  person_name: string
  role: string
  role_label: string
  status: string
  is_zone_officer?: boolean
}

export interface RelatedLeadershipScope {
  scope_type: LeadershipScopeType
  scope_id: string
  name: string
}

export interface ResolvedLeadershipScope {
  scope_type: LeadershipScopeType
  scope_id: string
  branch: string | null
  zone: string | null
  area: string | null
  unit_branch: string | null
  unit_zone: string | null
  unit_area: string | null
  related_scopes: RelatedLeadershipScope[]
}

export interface LeadershipRegistryData {
  scope_type: LeadershipScopeType
  scope_id: string
  roles: LeadershipRoleView[]
  youth_leader_candidates: YouthLeaderCandidate[]
  related_scopes: RelatedLeadershipScope[]
}

async function registryToken(event: H3Event, scope: PortalScope): Promise<string> {
  try {
    const admin = await directusAdminToken(event)
    if (admin) return admin
  } catch {
    // Fall back to the caller's token when the admin credential is absent.
  }
  return scope.token
}

export function personDisplayName(row: Record<string, unknown>): string {
  const preferred = String(row.preferred_name ?? '').trim()
  if (preferred) return preferred
  const full = [row.first_name, row.last_name]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join(' ')
  return full || 'Unnamed'
}

async function fetchPersonNames(
  event: H3Event,
  token: string,
  ids: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const unique = [...new Set(ids.filter(Boolean))]
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/people',
      {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk } },
          fields: 'id,first_name,last_name,preferred_name',
          limit: chunk.length,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const row of res.data) {
      names.set(String(row.id), personDisplayName(row))
    }
  }
  return names
}

async function fetchScopeName(
  event: H3Event,
  token: string,
  collection: 'areas' | 'zones',
  id: string,
): Promise<string | null> {
  const res = await directusFetch<{ data: { name?: string | null } | null }>(
    event,
    `/items/${collection}/${id}`,
    { accessToken: token, query: { fields: 'id,name' } },
  ).catch(() => ({ data: null }))
  return res.data?.name ? String(res.data.name) : null
}

/**
 * Validate that a branch/zone/area id is inside the caller's scope and exists.
 * Returns the denormalised placement columns to write on an appointment plus
 * the hierarchy placement and related parent scopes (for one-action multi-level
 * assignment and profile checkboxes).
 */
export async function resolveLeadershipScope(
  event: H3Event,
  scope: PortalScope,
  scopeType: LeadershipScopeType,
  scopeId: string,
): Promise<ResolvedLeadershipScope> {
  const token = await registryToken(event, scope)
  if (scopeType === 'branch') {
    resolveBranch(scope, scopeId)
    const branchRow = await findScopedItem<{
      id: string
      zone?: string | null
      area?: string | null
    }>(event, scope, 'branches', scopeId, {
      fields: ['id', 'zone', 'area'],
      scope: branchCollectionScope(scope),
    })
    const unitZone = branchRow.zone ? String(branchRow.zone) : null
    const unitArea = branchRow.area ? String(branchRow.area) : null
    const related: RelatedLeadershipScope[] = []
    if (unitZone) {
      related.push({
        scope_type: 'zone',
        scope_id: unitZone,
        name: (await fetchScopeName(event, token, 'zones', unitZone)) ?? 'Zone',
      })
    }
    if (unitArea) {
      related.push({
        scope_type: 'area',
        scope_id: unitArea,
        name: (await fetchScopeName(event, token, 'areas', unitArea)) ?? 'Area',
      })
    }
    return {
      scope_type: 'branch',
      scope_id: scopeId,
      branch: scopeId,
      zone: null,
      area: null,
      unit_branch: scopeId,
      unit_zone: unitZone,
      unit_area: unitArea,
      related_scopes: related,
    }
  }
  if (scopeType === 'zone') {
    requireZoneInScope(scope, scopeId, await scopeZoneIds(event, scope))
    const row = await directusFetch<{
      data: { id: string; area?: string | null; name?: string | null } | null
    }>(event, `/items/zones/${scopeId}`, {
      accessToken: token,
      query: { fields: 'id,area,name' },
    }).catch(() => ({ data: null }))
    if (!row.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Zone not found in your scope',
        data: { code: 'zone_not_found' },
      })
    }
    const unitArea = row.data.area ? String(row.data.area) : null
    const related: RelatedLeadershipScope[] = []
    if (unitArea) {
      related.push({
        scope_type: 'area',
        scope_id: unitArea,
        name: (await fetchScopeName(event, token, 'areas', unitArea)) ?? 'Area',
      })
    }
    return {
      scope_type: 'zone',
      scope_id: scopeId,
      branch: null,
      zone: scopeId,
      area: null,
      unit_branch: null,
      unit_zone: scopeId,
      unit_area: unitArea,
      related_scopes: related,
    }
  }
  if (!scope.isArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Area leadership roles are visible to the area team only',
      data: { code: 'area_out_of_scope' },
    })
  }
  const row = await directusFetch<{ data: { id: string } | null }>(
    event,
    `/items/areas/${scopeId}`,
    { accessToken: token, query: { fields: 'id' } },
  ).catch(() => ({ data: null }))
  if (!row.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Area not found',
      data: { code: 'area_not_found' },
    })
  }
  return {
    scope_type: 'area',
    scope_id: scopeId,
    branch: null,
    zone: null,
    area: scopeId,
    unit_branch: null,
    unit_zone: null,
    unit_area: scopeId,
    related_scopes: [],
  }
}

export function scopeFilterForLeadership(
  placement: ResolvedLeadershipScope,
): Record<string, unknown> {
  return {
    scope_type: { _eq: placement.scope_type },
    ...(placement.scope_type === 'branch'
      ? { branch: { _eq: placement.scope_id } }
      : placement.scope_type === 'zone'
        ? { zone: { _eq: placement.scope_id } }
        : { area: { _eq: placement.scope_id } }),
  }
}

export async function fetchActiveYouthOfficerCandidates(
  event: H3Event,
  scope: PortalScope,
  placement: ResolvedLeadershipScope,
): Promise<YouthLeaderCandidate[]> {
  const token = await registryToken(event, scope)
  const res = await directusFetch<{
    data: Array<{
      id: string
      person?: string | null
      role?: string | null
      scope_level?: string | null
      area?: string | null
      zone?: string | null
      branch?: string | null
      is_zone_officer?: boolean | null
      status?: string | null
    }>
  }>(event, '/items/youth_officers', {
    accessToken: token,
    query: {
      filter: {
        _and: [
          { status: { _in: ['active', 'acting'] } },
          { role: { _in: [...YOUTH_LEADER_OFFICER_ROLES] } },
        ],
      },
      fields: 'id,person,role,scope_level,area,zone,branch,is_zone_officer,status',
      sort: 'created_at',
      limit: -1,
    },
  }).catch(() => ({
    data: [] as Array<{
      id: string
      person?: string | null
      role?: string | null
      scope_level?: string | null
      area?: string | null
      zone?: string | null
      branch?: string | null
      is_zone_officer?: boolean | null
      status?: string | null
    }>,
  }))
  const rows = (res.data ?? []).filter((row) => {
    if (placement.scope_type === 'branch') {
      return (
        row.scope_level === 'branch' && String(row.branch ?? '') === placement.scope_id
      )
    }
    if (placement.scope_type === 'zone') {
      return (
        (row.scope_level === 'zone' && String(row.zone ?? '') === placement.scope_id) ||
        (row.scope_level === 'branch' &&
          String(row.zone ?? '') === placement.scope_id &&
          row.is_zone_officer === true)
      )
    }
    return row.scope_level === 'area' && String(row.area ?? '') === placement.scope_id
  })
  const names = await fetchPersonNames(
    event,
    token,
    rows.map((row) => String(row.person ?? '')),
  )
  return rows
    .filter((row) => row.person)
    .map((row) => ({
      id: String(row.id),
      person: String(row.person),
      person_name: names.get(String(row.person)) ?? 'Unnamed',
      role: String(row.role ?? ''),
      role_label:
        String(row.role ?? '') === 'youth_head'
          ? 'Youth Head'
          : String(row.role ?? '') === 'youth_leader'
            ? 'Youth Leader'
            : String(row.role ?? ''),
      status: String(row.status ?? 'active'),
      is_zone_officer: row.is_zone_officer === true,
    }))
}

/**
 * Read the active role list with the current holder for one scope plus the
 * Youth Officials candidates and related parent scopes.
 */
export async function loadLeadershipRegistry(
  event: H3Event,
  scope: PortalScope,
  placement: ResolvedLeadershipScope,
): Promise<LeadershipRegistryData> {
  const token = await registryToken(event, scope)
  const [positionsRes, appointmentsRes, candidates, departments] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        key: string
        name: string
        notes?: string | null
        sort_order?: number | null
        is_active?: boolean | null
      }>
    }>(event, '/items/leadership_positions', {
      accessToken: token,
      query: {
        fields: 'id,key,name,notes,sort_order,is_active',
        sort: 'sort_order,name',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        key: string
        name: string
        notes?: string | null
        sort_order?: number | null
        is_active?: boolean | null
      }>,
    })),
    directusFetch<{
      data: Array<{
        id: string
        person?: string | null
        assistant_person?: string | null
        position?: string | null
        acting?: boolean | null
        started_at?: string | null
        notes?: string | null
      }>
    }>(event, '/items/leadership_appointments', {
      accessToken: token,
      query: {
        filter: {
          _and: [{ status: { _eq: 'current' } }, scopeFilterForLeadership(placement)],
        },
        fields: 'id,person,assistant_person,position,acting,started_at,notes',
        sort: 'started_at',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        person?: string | null
        assistant_person?: string | null
        position?: string | null
        acting?: boolean | null
        started_at?: string | null
        notes?: string | null
      }>,
    })),
    fetchActiveYouthOfficerCandidates(event, scope, placement),
    departmentsForPlacement(event, scope, placement),
  ])
  const positions = (positionsRes.data ?? [])
    .map((row) => ({
      id: String(row.id),
      key: String(row.key ?? ''),
      name: String(row.name ?? ''),
      notes: row.notes ?? null,
      sort_order: Number(row.sort_order ?? 0),
      is_active: row.is_active !== false,
    }))
    .filter((row) => row.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  const appointmentByPosition = new Map<
    string,
    {
      id: string
      person: string | null
      assistant_person: string | null
      acting: boolean
      started_at: string | null
    }
  >()
  for (const row of appointmentsRes.data ?? []) {
    const positionId = String(row.position ?? '')
    if (!positionId || appointmentByPosition.has(positionId)) continue
    appointmentByPosition.set(positionId, {
      id: String(row.id),
      person: row.person ? String(row.person) : null,
      assistant_person: row.assistant_person ? String(row.assistant_person) : null,
      acting: row.acting === true,
      started_at: row.started_at ?? null,
    })
  }
  const names = await fetchPersonNames(
    event,
    token,
    [...appointmentByPosition.values()]
      .flatMap((appointment) => [
        appointment.person ?? '',
        appointment.assistant_person ?? '',
      ])
      .filter(Boolean),
  )
  const roles: LeadershipRoleView[] = positions.map((position) => {
    const appointment = appointmentByPosition.get(position.id) ?? null
    const matcher = departmentMatcherForPosition(position.key)
    const linkedDepartments = matcher
      ? departments
          .filter((department) => matcher(department))
          .map((department) => ({
            id: String(department.id),
            name: String(department.name ?? ''),
          }))
      : []
    return {
      ...position,
      appointment_id: appointment?.id ?? null,
      person: appointment?.person ?? null,
      person_name: appointment?.person ? (names.get(appointment.person) ?? null) : null,
      assistant_person: appointment?.assistant_person ?? null,
      assistant_person_name: appointment?.assistant_person
        ? (names.get(appointment.assistant_person) ?? null)
        : null,
      acting: appointment?.acting === true,
      started_at: appointment?.started_at ?? null,
      linked_departments: linkedDepartments,
    }
  })
  return {
    scope_type: placement.scope_type,
    scope_id: placement.scope_id,
    roles,
    youth_leader_candidates: candidates,
    related_scopes: placement.related_scopes,
  }
}
