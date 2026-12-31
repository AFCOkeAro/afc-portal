import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import type { PortalScope } from './portal'

interface PersonRow {
  id: string | number
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  worker_roles?: unknown
  branch?: string | null
  status?: string | null
}
interface BranchRow {
  id: string | number
  name?: string | null
  pastor?: string | null
}
interface LeaderRow {
  id: string | number
  name?: string | null
  leader?: string | null
  overseer?: string | null
}

async function lookupToken(event: H3Event, scope: PortalScope): Promise<string> {
  return directusAdminToken(event).catch(() => scope.token)
}

export function rolesOfPerson(row: { worker_roles?: unknown }): string[] {
  const raw = row.worker_roles
  if (Array.isArray(raw)) return raw.map((entry) => String(entry ?? '')).filter(Boolean)
  if (typeof raw === 'string' && raw.trim() !== '') return [raw]
  return []
}

export function isPastorWorker(row: { worker_roles?: unknown }): boolean {
  return rolesOfPerson(row).some((role) => /pastor/i.test(role))
}

function displayName(row: PersonRow): string {
  const full = [row.last_name, row.preferred_name || row.first_name]
    .filter((part) => part !== null && part !== undefined && String(part).trim() !== '')
    .map((part) => String(part).trim())
    .join(' ')
  return full || 'Unnamed Pastor'
}

/** Active Pastors in scope (worker-role Pastor or a pastoral leadership pointer). */
export async function loadPastorLeaveOptions(
  event: H3Event,
  scope: PortalScope,
): Promise<
  Array<{ id: string; name: string; branch: string | null; branch_name: string | null }>
> {
  const token = await lookupToken(event, scope)
  const branchFilter = scope.isArea ? {} : { id: { _in: scope.branchIds } }
  const [branchRes, zoneRes, areaRes] = await Promise.all([
    directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
      accessToken: token,
      query: {
        filter: branchFilter,
        fields: 'id,name,pastor',
        limit: -1,
      },
    }).catch(() => ({ data: [] as BranchRow[] })),
    directusFetch<{ data: LeaderRow[] }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name,leader', limit: -1 },
    }).catch(() => ({ data: [] as LeaderRow[] })),
    directusFetch<{ data: LeaderRow[] }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name,overseer', limit: -1 },
    }).catch(() => ({ data: [] as LeaderRow[] })),
  ])
  const branches = branchRes.data ?? []
  const inScopeBranchIds = new Set(branches.map((branch) => String(branch.id)))
  const pointerIds = new Set<string>()
  for (const branch of branches) if (branch.pastor) pointerIds.add(String(branch.pastor))
  for (const zone of zoneRes.data ?? []) {
    if (zone.leader && (scope.isArea || scope.zoneIds.includes(String(zone.id)))) {
      pointerIds.add(String(zone.leader))
    }
  }
  for (const area of areaRes.data ?? []) {
    if (area.overseer && (scope.isArea || scope.areaId === String(area.id))) {
      pointerIds.add(String(area.overseer))
    }
  }
  const peopleRes = await directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
    accessToken: token,
    query: {
      filter: {
        status: { _eq: 'active' },
        ...(scope.isArea ? {} : { branch: { _in: scope.branchIds } }),
      },
      fields: 'id,first_name,last_name,preferred_name,worker_roles,branch,status',
      limit: -1,
    },
  }).catch(() => ({ data: [] as PersonRow[] }))
  const byId = new Map<string, PersonRow>()
  for (const row of peopleRes.data ?? []) {
    if (isPastorWorker(row) || pointerIds.has(String(row.id)))
      byId.set(String(row.id), row)
  }
  const missingPointerIds = [...pointerIds].filter((id) => !byId.has(id))
  if (missingPointerIds.length > 0) {
    const extras = await directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
      accessToken: token,
      query: {
        filter: { id: { _in: missingPointerIds }, status: { _eq: 'active' } },
        fields: 'id,first_name,last_name,preferred_name,worker_roles,branch,status',
        limit: missingPointerIds.length,
      },
    }).catch(() => ({ data: [] as PersonRow[] }))
    for (const row of extras.data ?? []) byId.set(String(row.id), row)
  }
  const branchName = new Map(
    branches.map((branch) => [String(branch.id), branch.name ?? '']),
  )
  return [...byId.values()]
    .filter((row) => {
      const branchId = row.branch ? String(row.branch) : ''
      return scope.isArea || (branchId !== '' && inScopeBranchIds.has(branchId))
    })
    .map((row) => {
      const branchId = row.branch ? String(row.branch) : null
      return {
        id: String(row.id),
        name: displayName(row),
        branch: branchId,
        branch_name: branchId ? (branchName.get(branchId) ?? null) : null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function isPastorPerson(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<{ person: PersonRow | null; isPastor: boolean }> {
  const token = await lookupToken(event, scope)
  const personRes = await directusFetch<{ data: PersonRow | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: token,
      query: {
        fields: 'id,first_name,last_name,preferred_name,worker_roles,branch,status',
      },
    },
  ).catch(() => ({ data: null }))
  const person = personRes.data
  if (!person || String(person.status ?? 'active') !== 'active') {
    return { person, isPastor: false }
  }
  if (isPastorWorker(person)) return { person, isPastor: true }
  const [branchRes, zoneRes, areaRes] = await Promise.all([
    directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
      accessToken: token,
      query: { filter: { pastor: { _eq: personId } }, fields: 'id', limit: 1 },
    }).catch(() => ({ data: [] as BranchRow[] })),
    directusFetch<{ data: LeaderRow[] }>(event, '/items/zones', {
      accessToken: token,
      query: { filter: { leader: { _eq: personId } }, fields: 'id', limit: 1 },
    }).catch(() => ({ data: [] as LeaderRow[] })),
    directusFetch<{ data: LeaderRow[] }>(event, '/items/areas', {
      accessToken: token,
      query: { filter: { overseer: { _eq: personId } }, fields: 'id', limit: 1 },
    }).catch(() => ({ data: [] as LeaderRow[] })),
  ])
  const isPastor =
    (branchRes.data ?? []).length > 0 ||
    (zoneRes.data ?? []).length > 0 ||
    (areaRes.data ?? []).length > 0
  return { person, isPastor }
}
