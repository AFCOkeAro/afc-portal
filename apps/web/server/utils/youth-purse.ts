import type { H3Event } from 'h3'
import { YOUTH_OFFICER_ROLE_LABELS, toProperName, userStaffRoles } from '@afc/shared'
import { directusFetch } from './directus'
import type { PortalScope } from './portal'

export interface PurseEntity {
  id: string
  name: string
  zone?: string | null
  area?: string | null
}
export interface PurseEntities {
  areas: PurseEntity[]
  zones: PurseEntity[]
  branches: PurseEntity[]
}

export async function loadPurseEntities(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<{
  entities: PurseEntities
  allowedBranchIds: Set<string>
  allowedZoneIds: Set<string>
  allowedAreaIds: Set<string>
}> {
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
    directusFetch<{
      data: Array<{ id: string; name: string; area?: string | null }>
    }>(event, '/items/zones', {
      accessToken: token,
      query: { fields: 'id,name,area', limit: -1 },
    }).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name: string }> }>(event, '/items/areas', {
      accessToken: token,
      query: { fields: 'id,name', limit: -1 },
    }).catch(() => ({ data: [] })),
  ])
  const allBranches = branchesRes.data ?? []
  const allowedBranchIds = new Set(
    allBranches
      .filter((branch) => {
        if (scope.isArea) return !scope.areaId || branch.area === scope.areaId
        return scope.branchIds.includes(String(branch.id))
      })
      .map((branch) => String(branch.id)),
  )
  const allowedZoneIds = new Set<string>()
  for (const branch of allBranches) {
    if (allowedBranchIds.has(String(branch.id)) && branch.zone) {
      allowedZoneIds.add(String(branch.zone))
    }
  }
  for (const zone of scope.zoneIds) allowedZoneIds.add(zone)
  if (scope.isArea) {
    for (const zone of zonesRes.data ?? []) {
      if (!scope.areaId || zone.area === scope.areaId) allowedZoneIds.add(String(zone.id))
    }
  }
  // A custom youth role can hold an area scope without being area_admin
  // (area youth officers). Include that area so its area-level purse account
  // is visible alongside any zone/branch purses in scope.
  const allowedAreaIds = new Set<string>()
  if (scope.areaId) allowedAreaIds.add(String(scope.areaId))
  if (scope.isArea) {
    for (const area of areasRes.data ?? []) {
      if (!scope.areaId || area.id === scope.areaId) {
        allowedAreaIds.add(String(area.id))
      }
    }
  }
  const entities: PurseEntities = {
    branches: allBranches
      .filter((b) => allowedBranchIds.has(String(b.id)))
      .map((b) => ({
        id: String(b.id),
        name: String(b.name ?? ''),
        zone: b.zone ?? null,
        area: b.area ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    zones: (zonesRes.data ?? [])
      .filter((z) => allowedZoneIds.has(String(z.id)))
      .map((z) => ({
        id: String(z.id),
        name: String(z.name ?? ''),
        area: z.area ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    areas: (areasRes.data ?? [])
      .filter((a) => allowedAreaIds.has(String(a.id)))
      .map((a) => ({ id: String(a.id), name: String(a.name ?? '') }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
  return { entities, allowedBranchIds, allowedZoneIds, allowedAreaIds }
}

export function purseAccountInScope(
  row: {
    scope_level?: string | null
    area?: string | null
    zone?: string | null
    branch?: string | null
  },
  sets: {
    allowedBranchIds: Set<string>
    allowedZoneIds: Set<string>
    allowedAreaIds: Set<string>
  },
): boolean {
  if (row.scope_level === 'branch')
    return sets.allowedBranchIds.has(String(row.branch ?? ''))
  if (row.scope_level === 'zone') return sets.allowedZoneIds.has(String(row.zone ?? ''))
  if (row.scope_level === 'area') return sets.allowedAreaIds.has(String(row.area ?? ''))
  return false
}

/** Youth Purse approval workflow roles (Dec 2026). */
export const PURSE_APPROVER_ROLES = ['youth_leader', 'youth_head'] as const
export const PURSE_SECRETARY_ROLE = 'secretary'
export const PURSE_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'disbursed',
  'rejected',
] as const

export interface PurseScopeContext {
  branch: string | null
  zone: string | null
  area: string | null
}

export interface PurseOfficerRow {
  id: string
  person: string
  role: string
  scope_level: string | null
  area: string | null
  zone: string | null
  branch: string | null
  is_zone_officer: boolean
  status: string | null
}

export interface PurseApproverOption {
  person: string
  name: string
  roles: string[]
  role_label: string
  has_login: boolean
  email: string | null
}

export interface PurseActor {
  personId: string | null
  name: string
  email: string
  staffRole: string
  isAdmin: boolean
}

export function isPurseAdmin(scope: PortalScope): boolean {
  return userStaffRoles(scope.session.user).some(
    (role) => role === 'super_admin' || role === 'area_admin',
  )
}

/** Resolve an account's branch/zone/area coordinates for officer coverage checks. */
export async function loadPurseScopeContext(
  event: H3Event,
  token: string,
  account: Record<string, unknown>,
): Promise<PurseScopeContext> {
  const level = String(account.scope_level ?? '')
  if (level === 'branch') {
    const branchId = account.branch ? String(account.branch) : null
    const branch = branchId
      ? await directusFetch<{
          data: { id: string; zone?: string | null; area?: string | null } | null
        }>(event, `/items/branches/${branchId}`, {
          accessToken: token,
          query: { fields: 'id,zone,area' },
        })
          .then((res) => res.data)
          .catch(() => null)
      : null
    return {
      branch: branchId,
      zone: branch?.zone ? String(branch.zone) : null,
      area: branch?.area ? String(branch.area) : null,
    }
  }
  if (level === 'zone') {
    const zoneId = account.zone ? String(account.zone) : null
    const zone = zoneId
      ? await directusFetch<{ data: { id: string; area?: string | null } | null }>(
          event,
          `/items/zones/${zoneId}`,
          { accessToken: token, query: { fields: 'id,area' } },
        )
          .then((res) => res.data)
          .catch(() => null)
      : null
    return {
      branch: null,
      zone: zoneId,
      area: zone?.area ? String(zone.area) : null,
    }
  }
  return {
    branch: null,
    zone: null,
    area: account.area ? String(account.area) : null,
  }
}

/** Active/acting officers holding one of the requested roles. */
export async function fetchActivePurseOfficers(
  event: H3Event,
  token: string,
  roles: readonly string[],
): Promise<PurseOfficerRow[]> {
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/youth_officers',
    {
      accessToken: token,
      query: {
        filter: {
          role: { _in: [...roles] },
          status: { _in: ['active', 'acting'] },
        },
        fields: 'id,person,role,scope_level,area,zone,branch,is_zone_officer,status',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  return (res.data ?? [])
    .filter((row) => row.person)
    .map((row) => ({
      id: String(row.id),
      person: String(row.person),
      role: String(row.role ?? ''),
      scope_level: row.scope_level ? String(row.scope_level) : null,
      area: row.area ? String(row.area) : null,
      zone: row.zone ? String(row.zone) : null,
      branch: row.branch ? String(row.branch) : null,
      is_zone_officer: row.is_zone_officer === true,
      status: row.status ? String(row.status) : null,
    }))
}

/** True when the officer's placement (branch / zone / area) covers the account. */
export function officerCoversAccount(
  officer: Pick<PurseOfficerRow, 'branch' | 'zone' | 'area'>,
  ctx: PurseScopeContext,
): boolean {
  if (ctx.branch && officer.branch && officer.branch === ctx.branch) return true
  if (ctx.zone && officer.zone && officer.zone === ctx.zone) return true
  if (ctx.area && officer.area && officer.area === ctx.area) return true
  return false
}

export function actorHasPurseOfficerRole(
  personId: string | null,
  officers: PurseOfficerRow[],
  roles: readonly string[],
  ctx: PurseScopeContext,
): boolean {
  if (!personId) return false
  return officers.some(
    (officer) =>
      officer.person === personId &&
      roles.includes(officer.role) &&
      officerCoversAccount(officer, ctx),
  )
}

export async function loadPursePersonNames(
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
          limit: 100,
        },
      },
    ).catch(() => ({ data: [] }))
    for (const row of res.data ?? []) {
      const name =
        [
          toProperName(String(row.last_name ?? '')),
          toProperName(String(row.preferred_name || row.first_name || '')),
        ]
          .filter(Boolean)
          .join(' ')
          .trim() || 'Unnamed'
      names.set(String(row.id), name)
    }
  }
  return names
}

export async function loadPersonLoginMap(
  event: H3Event,
  token: string,
  personIds: string[],
): Promise<Map<string, string>> {
  const logins = new Map<string, string>()
  const unique = [...new Set(personIds.filter(Boolean))]
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    const res = await directusFetch<{
      data: Array<{ person?: string | null; email?: string | null }>
    }>(event, '/users', {
      accessToken: token,
      query: {
        filter: {
          person: { _in: chunk },
          status: { _eq: 'active' },
        },
        fields: 'person,email',
        limit: 200,
      },
    }).catch(() => ({ data: [] }))
    for (const row of res.data ?? []) {
      if (!row.person) continue
      const person = String(row.person)
      if (!logins.has(person)) logins.set(person, String(row.email ?? ''))
    }
  }
  return logins
}

/**
 * Eligible outflow approvers for an account: active/acting Youth Leaders or
 * Youth Heads whose placement covers the purse, with their portal login link.
 */
export async function loadPurseApprovers(
  event: H3Event,
  token: string,
  ctx: PurseScopeContext,
): Promise<PurseApproverOption[]> {
  const officers = await fetchActivePurseOfficers(event, token, PURSE_APPROVER_ROLES)
  const relevant = officers.filter((officer) => officerCoversAccount(officer, ctx))
  const rolesByPerson = new Map<string, Set<string>>()
  for (const officer of relevant) {
    const roles = rolesByPerson.get(officer.person) ?? new Set<string>()
    roles.add(officer.role)
    rolesByPerson.set(officer.person, roles)
  }
  const personIds = [...rolesByPerson.keys()]
  const [names, logins] = await Promise.all([
    loadPursePersonNames(event, token, personIds),
    loadPersonLoginMap(event, token, personIds),
  ])
  return personIds
    .map((person) => {
      const roles = [...(rolesByPerson.get(person) ?? [])]
      return {
        person,
        name: names.get(person) ?? 'Unnamed',
        roles,
        role_label: roles
          .map((role) => YOUTH_OFFICER_ROLE_LABELS[role] ?? role)
          .join(' / '),
        has_login: logins.has(person),
        email: logins.get(person) || null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function resolvePurseApprover(
  event: H3Event,
  token: string,
  ctx: PurseScopeContext,
  approverPersonId: string,
): Promise<PurseApproverOption> {
  const approvers = await loadPurseApprovers(event, token, ctx)
  const found = approvers.find((approver) => approver.person === approverPersonId)
  if (!found) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose an active Youth Leader or Youth Head for this purse',
      data: {
        code: 'validation_error',
        fields: {
          approver_person:
            'Choose an active Youth Leader or Youth Head covering this purse',
        },
      },
    })
  }
  if (!found.has_login) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That approver does not have a linked portal login yet',
      data: {
        code: 'validation_error',
        fields: {
          approver_person: `${found.name} does not have an active portal login linked to their person record`,
        },
      },
    })
  }
  return found
}

export async function loadPurseActor(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<PurseActor> {
  const personId = scope.session.user.personId
    ? String(scope.session.user.personId)
    : null
  let name = ''
  if (personId) {
    const names = await loadPursePersonNames(event, token, [personId])
    name = names.get(personId) ?? ''
  }
  if (!name) {
    name =
      String(scope.session.user.firstName ?? '').trim() ||
      String(scope.session.user.email ?? '').trim() ||
      'Portal user'
  }
  return {
    personId,
    name,
    email: String(scope.session.user.email ?? ''),
    staffRole: scope.role,
    isAdmin: isPurseAdmin(scope),
  }
}
