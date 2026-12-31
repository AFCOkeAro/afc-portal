import type { H3Event } from 'h3'
import type { PersonLeadershipRole } from '../../types/portal'
import type { PortalScope } from './portal'
import { can, scopeZoneIds } from './portal'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

async function readToken(event: H3Event, scope: PortalScope): Promise<string> {
  try {
    const admin = await directusAdminToken(event)
    if (admin) return admin
  } catch {
    // Fall back to the caller's token.
  }
  return scope.token
}

/**
 * Every leadership role linked to a person across the hierarchy:
 * Area Overseer, Zonal Pastor, Branch Pastor, configured leadership roles,
 * Bible Study Centre leader, conference-centre leader/AVS coordinator/
 * elementary superintendent. Scoped to what the caller can see.
 */
export async function loadPersonLeadershipRoles(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<PersonLeadershipRole[]> {
  const token = await readToken(event, scope)
  const visibleZones = scope.isArea
    ? []
    : await scopeZoneIds(event, scope).catch(() => [])
  const [branchesRes, zonesRes, areasRes, apptsRes, positionsRes, bscsRes, confsRes] =
    await Promise.all([
      can(scope, 'branches', 'read')
        ? directusFetch<{
            data: Array<{
              id: string
              name?: string | null
              pastor_acting?: boolean | null
            }>
          }>(event, '/items/branches', {
            accessToken: token,
            query: {
              filter: { pastor: { _eq: personId } },
              fields: 'id,name,pastor_acting',
              limit: -1,
            },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      can(scope, 'zones', 'read')
        ? directusFetch<{
            data: Array<{
              id: string
              name?: string | null
              leader_acting?: boolean | null
            }>
          }>(event, '/items/zones', {
            accessToken: token,
            query: {
              filter: { leader: { _eq: personId } },
              fields: 'id,name,leader_acting',
              limit: -1,
            },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      can(scope, 'areas', 'read')
        ? directusFetch<{
            data: Array<{
              id: string
              name?: string | null
              overseer_acting?: boolean | null
            }>
          }>(event, '/items/areas', {
            accessToken: token,
            query: {
              filter: { overseer: { _eq: personId } },
              fields: 'id,name,overseer_acting',
              limit: -1,
            },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      can(scope, 'leadership_appointments', 'read')
        ? directusFetch<{
            data: Array<{
              id: string
              person?: string | null
              assistant_person?: string | null
              position?: string | null
              scope_type?: string | null
              branch?: string | null
              zone?: string | null
              area?: string | null
              acting?: boolean | null
            }>
          }>(event, '/items/leadership_appointments', {
            accessToken: token,
            query: {
              filter: {
                status: { _eq: 'current' },
                _or: [
                  { person: { _eq: personId } },
                  { assistant_person: { _eq: personId } },
                ],
              },
              fields:
                'id,person,assistant_person,position,scope_type,branch,zone,area,acting',
              limit: -1,
            },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      can(scope, 'leadership_positions', 'read')
        ? directusFetch<{
            data: Array<{ id: string; key?: string | null; name?: string | null }>
          }>(event, '/items/leadership_positions', {
            accessToken: token,
            query: { fields: 'id,key,name', limit: -1 },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      can(scope, 'bible_study_centres', 'read')
        ? directusFetch<{
            data: Array<{
              id: string
              name?: string | null
              parent_branch?: string | null
              zone?: string | null
            }>
          }>(event, '/items/bible_study_centres', {
            accessToken: token,
            query: {
              filter: { leader: { _eq: personId } },
              fields: 'id,name,parent_branch,zone',
              limit: -1,
            },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
      can(scope, 'conference_centres', 'read')
        ? directusFetch<{
            data: Array<{
              id: string
              name?: string | null
              zone?: string | null
              branch?: string | null
              leader?: string | null
              avs_coordinator?: string | null
              elementary_superintendent?: string | null
            }>
          }>(event, '/items/conference_centres', {
            accessToken: token,
            query: {
              filter: {
                _or: [
                  { leader: { _eq: personId } },
                  { avs_coordinator: { _eq: personId } },
                  { elementary_superintendent: { _eq: personId } },
                ],
              },
              fields:
                'id,name,zone,branch,leader,avs_coordinator,elementary_superintendent',
              limit: -1,
            },
          }).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ])

  // Scope name lookups for configured appointments.
  const [allBranches, allZones, allAreas] = await Promise.all([
    apptsRes.data?.length
      ? directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
          event,
          '/items/branches',
          {
            accessToken: token,
            query: { fields: 'id,name', limit: -1 },
          },
        ).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),
    apptsRes.data?.length
      ? directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
          event,
          '/items/zones',
          {
            accessToken: token,
            query: { fields: 'id,name', limit: -1 },
          },
        ).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),
    apptsRes.data?.length
      ? directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
          event,
          '/items/areas',
          {
            accessToken: token,
            query: { fields: 'id,name', limit: -1 },
          },
        ).catch(() => ({ data: [] }))
      : Promise.resolve({ data: [] }),
  ])
  const branchName = new Map(
    allBranches.data.map((row) => [String(row.id), String(row.name ?? 'Branch')]),
  )
  const zoneName = new Map(
    allZones.data.map((row) => [String(row.id), String(row.name ?? 'Zone')]),
  )
  const areaName = new Map(
    allAreas.data.map((row) => [String(row.id), String(row.name ?? 'Area')]),
  )
  const positions = new Map((positionsRes.data ?? []).map((row) => [String(row.id), row]))
  const roles: PersonLeadershipRole[] = []

  for (const branch of branchesRes.data ?? []) {
    const id = String(branch.id)
    if (!scope.isArea && !scope.branchIds.includes(id)) continue
    const acting = branch.pastor_acting === true
    roles.push({
      key: `branch-pastor-${id}`,
      label: acting ? 'Acting Branch Pastor' : 'Branch Pastor',
      scope_level: 'branch',
      scope_id: id,
      scope_name: String(branch.name ?? 'Branch'),
      href: `/branches/${id}`,
      acting,
    })
  }
  for (const zone of zonesRes.data ?? []) {
    const id = String(zone.id)
    if (!scope.isArea && !visibleZones.includes(id)) continue
    const acting = zone.leader_acting === true
    roles.push({
      key: `zone-leader-${id}`,
      label: acting ? 'Acting Zonal Pastor' : 'Zonal Pastor',
      scope_level: 'zone',
      scope_id: id,
      scope_name: String(zone.name ?? 'Zone'),
      href: `/zones/${id}`,
      acting,
    })
  }
  for (const area of areasRes.data ?? []) {
    const id = String(area.id)
    if (!scope.isArea && scope.areaId !== id) continue
    const acting = area.overseer_acting === true
    roles.push({
      key: `area-overseer-${id}`,
      label: acting ? 'Acting Area Overseer' : 'Area Overseer',
      scope_level: 'area',
      scope_id: id,
      scope_name: String(area.name ?? 'Area'),
      href: `/areas/${id}`,
      acting,
    })
  }
  for (const appointment of apptsRes.data ?? []) {
    const scopeType = String(appointment.scope_type ?? '')
    const scopeId =
      scopeType === 'branch'
        ? String(appointment.branch ?? '')
        : scopeType === 'zone'
          ? String(appointment.zone ?? '')
          : String(appointment.area ?? '')
    if (!scopeId) continue
    if (scopeType === 'branch' && !scope.isArea && !scope.branchIds.includes(scopeId)) {
      continue
    }
    if (scopeType === 'zone' && !scope.isArea && !visibleZones.includes(scopeId)) {
      continue
    }
    if (scopeType === 'area' && !scope.isArea && scope.areaId !== scopeId) continue
    const position = positions.get(String(appointment.position ?? ''))
    if (!position) continue
    const isAssistant =
      String(appointment.assistant_person ?? '') === personId &&
      String(appointment.person ?? '') !== personId
    const acting = appointment.acting === true
    const baseLabel = String(position.name ?? position.key ?? 'Leadership role')
    const label = isAssistant
      ? `Assistant ${baseLabel}`
      : acting
        ? `Acting ${baseLabel}`
        : baseLabel
    roles.push({
      key: `appointment-${String(appointment.id)}`,
      label,
      scope_level: scopeType as 'branch' | 'zone' | 'area',
      scope_id: scopeId,
      scope_name:
        scopeType === 'branch'
          ? (branchName.get(scopeId) ?? 'Branch')
          : scopeType === 'zone'
            ? (zoneName.get(scopeId) ?? 'Zone')
            : (areaName.get(scopeId) ?? 'Area'),
      href: `/${scopeType === 'branch' ? 'branches' : scopeType === 'zone' ? 'zones' : 'areas'}/${scopeId}`,
      acting,
    })
  }
  for (const bsc of bscsRes.data ?? []) {
    const parentBranch = bsc.parent_branch ? String(bsc.parent_branch) : ''
    const zoneId = bsc.zone ? String(bsc.zone) : ''
    const visible = scope.isArea
      ? true
      : scope.zoneIds.length > 0
        ? visibleZones.includes(zoneId)
        : scope.branchIds.includes(parentBranch)
    if (!visible) continue
    roles.push({
      key: `bsc-leader-${String(bsc.id)}`,
      label: 'Bible Study Centre Leader',
      scope_level: 'bsc',
      scope_id: String(bsc.id),
      scope_name: String(bsc.name ?? 'Bible Study Centre'),
      href: `/bscs/${String(bsc.id)}`,
      acting: false,
    })
  }
  for (const centre of confsRes.data ?? []) {
    const zoneId = centre.zone ? String(centre.zone) : ''
    const branchId = centre.branch ? String(centre.branch) : ''
    const visible = scope.isArea
      ? true
      : scope.zoneIds.length > 0
        ? visibleZones.includes(zoneId)
        : scope.branchIds.includes(branchId)
    if (!visible) continue
    const base = {
      scope_level: 'conference_centre' as const,
      scope_id: String(centre.id),
      scope_name: String(centre.name ?? 'Conference Centre'),
      href: `/conference-centres/${String(centre.id)}`,
      acting: false,
    }
    if (String(centre.leader ?? '') === personId) {
      roles.push({
        ...base,
        key: `conference-leader-${String(centre.id)}`,
        label: 'Conference Centre Leader',
      })
    }
    if (String(centre.avs_coordinator ?? '') === personId) {
      roles.push({
        ...base,
        key: `conference-avs-${String(centre.id)}`,
        label: 'Conference AVS Coordinator',
      })
    }
    if (String(centre.elementary_superintendent ?? '') === personId) {
      roles.push({
        ...base,
        key: `conference-elementary-${String(centre.id)}`,
        label: 'Conference Elementary Superintendent',
      })
    }
  }
  const rank: Record<string, number> = {
    area: 0,
    zone: 1,
    branch: 2,
    conference_centre: 3,
    bsc: 4,
  }
  return roles.sort(
    (a, b) =>
      (rank[a.scope_level] ?? 9) - (rank[b.scope_level] ?? 9) ||
      a.scope_name.localeCompare(b.scope_name) ||
      a.label.localeCompare(b.label),
  )
}
