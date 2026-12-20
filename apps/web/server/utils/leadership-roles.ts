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
  acting: boolean
  started_at: string | null
}

export interface YouthLeaderCandidate {
  id: string
  person: string
  person_name: string
  role: string
  role_label: string
  status: string
}

export interface ResolvedLeadershipScope {
  scope_type: LeadershipScopeType
  scope_id: string
  branch: string | null
  zone: string | null
  area: string | null
}

export interface LeadershipRegistryData {
  scope_type: LeadershipScopeType
  scope_id: string
  roles: LeadershipRoleView[]
  youth_leader_candidates: YouthLeaderCandidate[]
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

/**
 * Validate that a branch/zone/area id is inside the caller's scope and exists.
 * Returns the denormalised placement columns to write on an appointment.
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
    await findScopedItem(event, scope, 'branches', scopeId, {
      fields: ['id'],
      scope: branchCollectionScope(scope),
    })
    return {
      scope_type: 'branch',
      scope_id: scopeId,
      branch: scopeId,
      zone: null,
      area: null,
    }
  }
  if (scopeType === 'zone') {
    requireZoneInScope(scope, scopeId, await scopeZoneIds(event, scope))
    const row = await directusFetch<{ data: { id: string } | null }>(
      event,
      `/items/zones/${scopeId}`,
      { accessToken: token, query: { fields: 'id' } },
    ).catch(() => ({ data: null }))
    if (!row.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Zone not found in your scope',
        data: { code: 'zone_not_found' },
      })
    }
    return {
      scope_type: 'zone',
      scope_id: scopeId,
      branch: null,
      zone: scopeId,
      area: null,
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
  const scopeField =
    placement.scope_type === 'branch'
      ? 'branch'
      : placement.scope_type === 'zone'
        ? 'zone'
        : 'area'
  const res = await directusFetch<{
    data: Array<{
      id: string
      person?: string | null
      role?: string | null
      scope_level?: string | null
      status?: string | null
    }>
  }>(event, '/items/youth_officers', {
    accessToken: token,
    query: {
      filter: {
        _and: [
          { scope_level: { _eq: placement.scope_type } },
          { [scopeField]: { _eq: placement.scope_id } },
          { status: { _in: ['active', 'acting'] } },
          { role: { _in: [...YOUTH_LEADER_OFFICER_ROLES] } },
        ],
      },
      fields: 'id,person,role,scope_level,status',
      sort: 'created_at',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  const rows = res.data ?? []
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
    }))
}

/**
 * Read the active role list with the current holder for one scope plus the
 * Youth Officials candidates allowed for the Youth Leader office.
 */
export async function loadLeadershipRegistry(
  event: H3Event,
  scope: PortalScope,
  placement: ResolvedLeadershipScope,
): Promise<LeadershipRegistryData> {
  const token = await registryToken(event, scope)
  const [positionsRes, appointmentsRes, candidates] = await Promise.all([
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
        fields: 'id,person,position,acting,started_at,notes',
        sort: 'started_at',
        limit: -1,
      },
    }).catch(() => ({
      data: [] as Array<{
        id: string
        person?: string | null
        position?: string | null
        acting?: boolean | null
        started_at?: string | null
        notes?: string | null
      }>,
    })),
    fetchActiveYouthOfficerCandidates(event, scope, placement),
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
      acting: row.acting === true,
      started_at: row.started_at ?? null,
    })
  }
  const names = await fetchPersonNames(
    event,
    token,
    [...appointmentByPosition.values()]
      .map((appointment) => appointment.person ?? '')
      .filter(Boolean),
  )
  const roles: LeadershipRoleView[] = positions.map((position) => {
    const appointment = appointmentByPosition.get(position.id) ?? null
    return {
      ...position,
      appointment_id: appointment?.id ?? null,
      person: appointment?.person ?? null,
      person_name: appointment?.person ? (names.get(appointment.person) ?? null) : null,
      acting: appointment?.acting === true,
      started_at: appointment?.started_at ?? null,
    }
  })
  return {
    scope_type: placement.scope_type,
    scope_id: placement.scope_id,
    roles,
    youth_leader_candidates: candidates,
  }
}

/** Youth Leader must be picked from active/acting Youth Officials for this scope. */
export async function assertYouthLeaderCandidate(
  event: H3Event,
  scope: PortalScope,
  placement: ResolvedLeadershipScope,
  personId: string,
): Promise<void> {
  const candidates = await fetchActiveYouthOfficerCandidates(event, scope, placement)
  if (!candidates.some((candidate) => candidate.person === personId)) {
    throw createError({
      statusCode: 422,
      statusMessage:
        'Choose a Youth Leader from the active Youth Officials for this scope',
      data: {
        code: 'youth_officer_required',
        fields: {
          person: 'Pick someone listed in Youth Officials for this branch, zone or area',
        },
      },
    })
  }
}
