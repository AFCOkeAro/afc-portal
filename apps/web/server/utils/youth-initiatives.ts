import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import type { PortalScope } from './portal'

export interface BranchLookup {
  name: string
  zone: string | null
  area: string | null
}
export interface InitiativeLookups {
  branches: Map<string, BranchLookup>
  zones: Map<string, string>
  areas: Map<string, string>
}

export async function initiativeToken(event: H3Event): Promise<string> {
  try {
    const admin = await directusAdminToken(event)
    if (admin) return admin
  } catch {
    // Fall back to the server token.
  }
  return String(useRuntimeConfig(event).directusServerToken ?? '')
}

export async function loadInitiativeLookups(
  event: H3Event,
  token: string,
): Promise<InitiativeLookups> {
  const [branchesRes, zonesRes, areasRes] = await Promise.all([
    directusFetch<{
      data: Array<{
        id: string
        name: string
        zone?: string | null
        area?: string | null
      }>
    }>(event, '/items/branches', {
      accessToken: token,
      query: { fields: 'id,name,zone,area', limit: -1 },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name: string }> }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name', limit: -1 },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name: string }> }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name', limit: -1 },
    }).catch(() => ({ data: [] })),
  ])
  const branches = new Map<string, BranchLookup>()
  for (const row of branchesRes.data ?? []) {
    branches.set(String(row.id), {
      name: String(row.name ?? ''),
      zone: row.zone ? String(row.zone) : null,
      area: row.area ? String(row.area) : null,
    })
  }
  const zones = new Map<string, string>(
    (zonesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
  )
  const areas = new Map<string, string>(
    (areasRes.data ?? []).map((row) => [String(row.id), String(row.name ?? '')]),
  )
  return { branches, zones, areas }
}

export function initiativeRowVisible(
  scope: PortalScope,
  row: Record<string, unknown>,
  lookups: InitiativeLookups,
): boolean {
  const branchId = row.branch ? String(row.branch) : ''
  if (!branchId) return true
  if (scope.isArea) {
    if (!scope.areaId) return true
    return lookups.branches.get(branchId)?.area === scope.areaId
  }
  return scope.branchIds.includes(branchId)
}

export async function resolvePersonPlacement(
  event: H3Event,
  scope: PortalScope,
  token: string,
  personId: string,
): Promise<{ branch: string | null; zone: string | null; name: string }> {
  const res = await directusFetch<{
    data: {
      id: string
      first_name?: string | null
      last_name?: string | null
      preferred_name?: string | null
      branch?: string | null
    }
  }>(event, `/items/people/${personId}`, {
    accessToken: token,
    query: { fields: 'id,first_name,last_name,preferred_name,branch' },
  }).catch(() => ({ data: null }))
  const person = res.data
  if (!person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That person was not found',
      data: { code: 'not_found' },
    })
  }
  const branchId = person.branch ? String(person.branch) : null
  let zoneId: string | null = null
  if (branchId) {
    const branch = await directusFetch<{
      data: { zone?: string | null; area?: string | null }
    }>(event, `/items/branches/${branchId}`, {
      accessToken: token,
      query: { fields: 'zone,area' },
    }).catch(() => ({
      data: { zone: null as string | null, area: null as string | null },
    }))
    zoneId = branch.data?.zone ? String(branch.data.zone) : null
    if (!scope.isArea) {
      if (!scope.branchIds.includes(branchId)) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That person is outside your branch scope',
          data: { code: 'person_out_of_scope' },
        })
      }
    } else if (
      scope.areaId &&
      branch.data?.area &&
      String(branch.data.area) !== scope.areaId
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That person is outside your area scope',
        data: { code: 'person_out_of_scope' },
      })
    }
  }
  const name =
    [person.last_name, person.preferred_name || person.first_name]
      .filter(Boolean)
      .join(' ')
      .trim() || 'Unnamed youth'
  return { branch: branchId, zone: zoneId, name }
}

export async function loadPersonNames(
  event: H3Event,
  token: string,
  ids: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const unique = [...new Set(ids.filter(Boolean))]
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    const res = await directusFetch<{
      data: Array<{
        id: string
        first_name?: string | null
        last_name?: string | null
        preferred_name?: string | null
      }>
    }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { id: { _in: chunk } },
        fields: 'id,first_name,last_name,preferred_name',
        limit: 100,
      },
    }).catch(() => ({ data: [] }))
    for (const row of res.data ?? []) {
      const name =
        [row.last_name, row.preferred_name || row.first_name]
          .filter(Boolean)
          .join(' ')
          .trim() || 'Unnamed youth'
      names.set(String(row.id), name)
    }
  }
  return names
}

export async function sessionPersonProfile(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<{ name: string; phone: string | null }> {
  const personId = scope.session.user.personId
  if (personId) {
    const res = await directusFetch<{
      data: {
        first_name?: string | null
        last_name?: string | null
        preferred_name?: string | null
        phone?: string | null
      } | null
    }>(event, `/items/people/${personId}`, {
      accessToken: token,
      query: { fields: 'first_name,last_name,preferred_name,phone' },
    }).catch(() => ({ data: null }))
    if (res.data) {
      const name =
        [res.data.last_name, res.data.preferred_name || res.data.first_name]
          .filter(Boolean)
          .join(' ')
          .trim() || String(scope.session.user.firstName ?? '').trim()
      if (name) {
        return {
          name,
          phone:
            typeof res.data.phone === 'string' && res.data.phone ? res.data.phone : null,
        }
      }
    }
  }
  return {
    name:
      String(scope.session.user.firstName ?? '').trim() ||
      String(scope.session.user.email ?? 'Portal user'),
    phone: null,
  }
}
