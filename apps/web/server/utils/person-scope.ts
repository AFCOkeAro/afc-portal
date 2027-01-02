import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

async function scopeLookupToken(event: H3Event): Promise<string> {
  const server = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (server) return server
  try {
    return await directusAdminToken(event)
  } catch {
    return ''
  }
}

export interface LiveUserScope {
  branchId: string | null
  branchIds: string[]
  zoneId: string | null
  zoneIds: string[]
  areaId: string | null
  personId: string | null
}

export function scopeHasValues(
  scope: Pick<LiveUserScope, 'branchId' | 'branchIds' | 'zoneId' | 'zoneIds' | 'areaId'>,
): boolean {
  return Boolean(
    scope.branchId ||
    scope.branchIds.length > 0 ||
    scope.zoneId ||
    scope.zoneIds.length > 0 ||
    scope.areaId,
  )
}

function uniqueIds(...values: Array<unknown>): string[] {
  return [
    ...new Set(
      values
        .flatMap((value) => (Array.isArray(value) ? value : [value]))
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
}

/**
 * Resolve the current scope for a session user when the sealed session has no
 * scope. Reads the live user row first (an administrator may have just set an
 * area/zone/branch) and then derives leadership/youth-officer scope from the
 * linked person. Fail-closed: returns empty values when nothing resolves.
 */
export async function resolveLiveUserScope(
  event: H3Event,
  user: {
    id?: string | null
    personId?: string | null
    branchId?: string | null
    branchIds?: string[] | null
    zoneId?: string | null
    zoneIds?: string[] | null
    areaId?: string | null
  },
): Promise<LiveUserScope> {
  const result: LiveUserScope = {
    branchId: user.branchId ?? null,
    branchIds: uniqueIds(user.branchId, user.branchIds ?? []),
    zoneId: user.zoneId ?? null,
    zoneIds: uniqueIds(user.zoneId, user.zoneIds ?? []),
    areaId: user.areaId ?? null,
    personId: user.personId ?? null,
  }
  if (scopeHasValues(result)) return result
  const token = await scopeLookupToken(event)
  if (token && user.id) {
    try {
      const live = await directusFetch<{
        data: {
          branch?: string | null
          branch_ids?: string[] | null
          zone?: string | null
          zone_ids?: string[] | null
          area?: string | null
          person?: string | null
          member_person?: string | null
        }
      }>(event, `/users/${user.id}`, {
        accessToken: token,
        query: { fields: 'branch,branch_ids,zone,zone_ids,area,person,member_person' },
      })
      const row = live.data ?? {}
      result.branchId = row.branch ?? result.branchId
      result.branchIds = uniqueIds(
        result.branchId,
        result.branchIds,
        row.branch_ids ?? [],
      )
      result.zoneId = row.zone ?? result.zoneId
      result.zoneIds = uniqueIds(result.zoneId, result.zoneIds, row.zone_ids ?? [])
      result.areaId = row.area ?? result.areaId
      result.personId = result.personId ?? row.person ?? row.member_person ?? null
    } catch {
      // Fall through to person-scope hints.
    }
  }
  if (!scopeHasValues(result) && result.personId && token) {
    const hints = await resolvePersonScopeHints(event, token, result.personId).catch(
      () => ({
        areaId: null,
        zoneId: null,
        branchId: null,
        level: null,
      }),
    )
    result.areaId = hints.areaId
    result.zoneId = hints.zoneId
    result.zoneIds = uniqueIds(hints.zoneId)
    result.branchId = hints.branchId
    result.branchIds = uniqueIds(hints.branchId)
  }
  return result
}

export interface PersonScopeHints {
  areaId: string | null
  zoneId: string | null
  branchId: string | null
  level: 'area' | 'zone' | 'branch' | null
}

/** Derive a person's effective leadership scope (youth officer, pastor, leader, overseer). */
export async function resolvePersonScopeHints(
  event: H3Event,
  token: string,
  personId: string,
): Promise<PersonScopeHints> {
  const empty: PersonScopeHints = {
    areaId: null,
    zoneId: null,
    branchId: null,
    level: null,
  }
  if (!token || !personId) return empty
  const [officers, branches, zones, areas, appointments] = await Promise.all([
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_officers',
      {
        accessToken: token,
        query: {
          filter: { person: { _eq: personId }, status: { _in: ['active', 'acting'] } },
          fields: 'id,scope_level,area,zone,branch',
          limit: 20,
        },
      },
    ).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(event, '/items/branches', {
      accessToken: token,
      query: {
        filter: { pastor: { _eq: personId } },
        fields: 'id,zone,area',
        limit: 5,
      },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(event, '/items/zones', {
      accessToken: token,
      query: {
        filter: { leader: { _eq: personId } },
        fields: 'id,area',
        limit: 5,
      },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(event, '/items/areas', {
      accessToken: token,
      query: {
        filter: { overseer: { _eq: personId } },
        fields: 'id',
        limit: 5,
      },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/leadership_appointments',
      {
        accessToken: token,
        query: {
          filter: {
            status: { _eq: 'current' },
            _or: [{ person: { _eq: personId } }, { assistant_person: { _eq: personId } }],
          },
          fields: 'scope_type,branch,zone,area',
          limit: 20,
        },
      },
    ).catch(() => ({ data: [] })),
  ])
  // Church leadership pointers win over youth-officer portfolios: a branch
  // pastor who also serves as a zone/area youth officer stays branch-scoped.
  if ((areas.data ?? []).length > 0) {
    return {
      areaId: String(areas.data[0]!.id),
      zoneId: null,
      branchId: null,
      level: 'area',
    }
  }
  if ((zones.data ?? []).length > 0) {
    const row = zones.data[0]!
    return {
      areaId: row.area ? String(row.area) : null,
      zoneId: String(row.id),
      branchId: null,
      level: 'zone',
    }
  }
  if ((branches.data ?? []).length > 0) {
    const row = branches.data[0]!
    return {
      areaId: row.area ? String(row.area) : null,
      zoneId: row.zone ? String(row.zone) : null,
      branchId: String(row.id),
      level: 'branch',
    }
  }
  const appointmentArea = (appointments.data ?? []).find(
    (row) => row.scope_type === 'area' && row.area,
  )
  if (appointmentArea) {
    return {
      areaId: String(appointmentArea.area),
      zoneId: null,
      branchId: null,
      level: 'area',
    }
  }
  const appointmentZone = (appointments.data ?? []).find(
    (row) => row.scope_type === 'zone' && row.zone,
  )
  if (appointmentZone) {
    return {
      areaId: null,
      zoneId: String(appointmentZone.zone),
      branchId: null,
      level: 'zone',
    }
  }
  const appointmentBranch = (appointments.data ?? []).find(
    (row) => row.scope_type === 'branch' && row.branch,
  )
  if (appointmentBranch) {
    return {
      areaId: null,
      zoneId: null,
      branchId: String(appointmentBranch.branch),
      level: 'branch',
    }
  }
  const officerArea = (officers.data ?? []).find(
    (row) => row.scope_level === 'area' && row.area,
  )
  if (officerArea) {
    return {
      areaId: String(officerArea.area),
      zoneId: null,
      branchId: null,
      level: 'area',
    }
  }
  const officerZone = (officers.data ?? []).find(
    (row) => row.scope_level === 'zone' && row.zone,
  )
  if (officerZone) {
    return {
      areaId: officerZone.area ? String(officerZone.area) : null,
      zoneId: String(officerZone.zone),
      branchId: null,
      level: 'zone',
    }
  }
  const officerBranch = (officers.data ?? []).find(
    (row) => row.scope_level === 'branch' && row.branch,
  )
  if (officerBranch) {
    return {
      areaId: officerBranch.area ? String(officerBranch.area) : null,
      zoneId: officerBranch.zone ? String(officerBranch.zone) : null,
      branchId: String(officerBranch.branch),
      level: 'branch',
    }
  }
  // Member / ordinary worker fallback (board Dec 2026): use the person's
  // home branch, then an active department placement branch, to resolve
  // their branch/zone/area so "My church profile" works without a staff grant.
  try {
    let branchId: string | null = null
    const person = await directusFetch<{ data: { branch?: string | null } | null }>(
      event,
      `/items/people/${personId}`,
      {
        accessToken: token,
        query: { fields: 'branch' },
      },
    ).catch(() => ({ data: null }))
    branchId = person.data?.branch ? String(person.data.branch) : null
    if (!branchId) {
      const placements = await directusFetch<{
        data: Array<{ branch?: string | null }>
      }>(event, '/items/people_departments', {
        accessToken: token,
        query: {
          filter: {
            _and: [
              { people: { _eq: personId } },
              { status: { _eq: 'active' } },
              { branch: { _nnull: true } },
            ],
          },
          fields: 'branch',
          limit: 1,
        },
      }).catch(() => ({ data: [] as Array<{ branch?: string | null }> }))
      branchId = placements.data[0]?.branch ? String(placements.data[0].branch) : null
    }
    if (branchId) {
      const branch = await directusFetch<{
        data: { id: string; zone?: string | null; area?: string | null } | null
      }>(event, `/items/branches/${branchId}`, {
        accessToken: token,
        query: { fields: 'id,zone,area' },
      }).catch(() => ({ data: null }))
      if (branch.data) {
        return {
          areaId: branch.data.area ? String(branch.data.area) : null,
          zoneId: branch.data.zone ? String(branch.data.zone) : null,
          branchId: String(branch.data.id),
          level: 'branch',
        }
      }
    }
  } catch {
    // Fall through to empty scope.
  }
  return empty
}
