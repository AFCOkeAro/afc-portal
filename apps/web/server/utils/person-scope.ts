import type { H3Event } from 'h3'
import { directusFetch } from './directus'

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
  const [officers, branches, zones, areas] = await Promise.all([
    directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_officers',
      {
        accessToken: token,
        query: {
          filter: { person: { _eq: personId }, status: { _eq: 'active' } },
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
  ])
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
  if ((areas.data ?? []).length > 0) {
    return {
      areaId: String(areas.data[0]!.id),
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
  if ((zones.data ?? []).length > 0) {
    const row = zones.data[0]!
    return {
      areaId: row.area ? String(row.area) : null,
      zoneId: String(row.id),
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
  if ((branches.data ?? []).length > 0) {
    const row = branches.data[0]!
    return {
      areaId: row.area ? String(row.area) : null,
      zoneId: row.zone ? String(row.zone) : null,
      branchId: String(row.id),
      level: 'branch',
    }
  }
  return empty
}
