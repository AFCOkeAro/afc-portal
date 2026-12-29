import type { H3Event } from 'h3'
import { YOUTH_OFFICER_SCOPE_ROLES } from '@afc/shared'
import type { YouthOfficerScope } from '@afc/shared'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { scopeZoneIds, type PortalScope } from './portal'
import { loadPositionRoleCatalog } from './position-modules'

export const YOUTH_OFFICER_FIELDS = [
  'id',
  'person',
  'role',
  'scope_level',
  'area',
  'zone',
  'branch',
  'is_zone_officer',
  'status',
  'notes',
  'created_by',
  'created_at',
  'updated_at',
]

export async function officerToken(event: H3Event): Promise<string> {
  try {
    const admin = await directusAdminToken(event)
    if (admin) return admin
  } catch {
    // Fall back to the configured server token.
  }
  return String(useRuntimeConfig(event).directusServerToken ?? '')
}

export async function fetchAllOfficers(
  event: H3Event,
  scope: PortalScope,
): Promise<Array<Record<string, unknown>>> {
  const token = await officerToken(event)
  const rows: Array<Record<string, unknown>> = []
  let page = 1
  for (;;) {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/youth_officers',
      {
        accessToken: token,
        query: {
          fields: YOUTH_OFFICER_FIELDS.join(','),
          sort: 'created_at',
          page,
          limit: 200,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    rows.push(...res.data)
    if (res.data.length < 200) break
    page += 1
  }
  const zones = scope.isArea
    ? []
    : scope.zoneIds.length > 0
      ? scope.zoneIds
      : await scopeZoneIds(event, scope).catch(() => [])
  const zoneSet = new Set(zones)
  return rows
    .filter((row) => {
      if (scope.areaId && row.area && String(row.area) !== scope.areaId) return false
      if (scope.isArea) return true
      const branch = row.branch ? String(row.branch) : ''
      const zone = row.zone ? String(row.zone) : ''
      // A branch-scoped user never sees area-level officers; a zone-scoped
      // user sees zone + branch rows but no area rows.
      if (row.scope_level === 'area') return false
      if (row.scope_level === 'zone') {
        return scope.zoneIds.length > 0 && zoneSet.has(zone)
      }
      if (row.scope_level === 'branch') return scope.branchIds.includes(branch)
      return false
    })
    .map((row) => ({ ...row, id: String(row.id) }))
}

export async function enrichOfficers(
  event: H3Event,
  rows: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  const token = await officerToken(event)
  const personIds = [...new Set(rows.map((r) => String(r.person ?? '')).filter(Boolean))]
  const branchIds = [...new Set(rows.map((r) => String(r.branch ?? '')).filter(Boolean))]
  const zoneIds = [...new Set(rows.map((r) => String(r.zone ?? '')).filter(Boolean))]
  const areaIds = [...new Set(rows.map((r) => String(r.area ?? '')).filter(Boolean))]
  const people = new Map<string, { name: string | null; phone: string | null }>()
  const branches = new Map<string, string>()
  const zones = new Map<string, string>()
  const areas = new Map<string, string>()
  if (personIds.length > 0) {
    for (let i = 0; i < personIds.length; i += 100) {
      const chunk = personIds.slice(i, i + 100)
      const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/people',
        {
          accessToken: token,
          query: {
            filter: { id: { _in: chunk } },
            fields: 'id,first_name,last_name,preferred_name,phone',
            limit: 100,
          },
        },
      ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
      for (const row of res.data) {
        const name =
          [row.last_name, row.preferred_name || row.first_name]
            .filter(Boolean)
            .join(' ')
            .trim() || 'Unnamed'
        people.set(String(row.id), {
          name,
          phone: typeof row.phone === 'string' ? row.phone : null,
        })
      }
    }
  }
  const loadNames = async (
    collection: 'branches' | 'zones' | 'areas',
    ids: string[],
    map: Map<string, string>,
  ) => {
    if (ids.length === 0) return
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      `/items/${collection}`,
      {
        accessToken: token,
        query: { filter: { id: { _in: ids } }, fields: 'id,name', limit: ids.length },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const row of res.data) map.set(String(row.id), String(row.name ?? ''))
  }
  await Promise.all([
    loadNames('branches', branchIds, branches),
    loadNames('zones', zoneIds, zones),
    loadNames('areas', areaIds, areas),
  ])
  return rows.map((row) => {
    const person = people.get(String(row.person ?? ''))
    return {
      ...row,
      person_name: person?.name ?? null,
      person_phone: person?.phone ?? null,
      branch_name: row.branch ? (branches.get(String(row.branch)) ?? null) : null,
      zone_name: row.zone ? (zones.get(String(row.zone)) ?? null) : null,
      area_name: row.area ? (areas.get(String(row.area)) ?? null) : null,
    }
  })
}

export interface OfficerPlacement {
  scope_level: YouthOfficerScope
  role: string
  area: string | null
  zone: string | null
  branch: string | null
  is_zone_officer: boolean
}

export async function youthOfficerRoleAllowed(
  event: H3Event,
  scopeLevel: string,
  role: string,
): Promise<boolean> {
  const cleanRole = String(role ?? '').trim()
  if (!cleanRole) return false
  const allowedBuiltIn =
    YOUTH_OFFICER_SCOPE_ROLES[scopeLevel as keyof typeof YOUTH_OFFICER_SCOPE_ROLES]
  if (allowedBuiltIn?.includes(cleanRole as never)) return true
  const token = await officerToken(event)
  const catalog = await loadPositionRoleCatalog(event, token)
  return catalog.youth.some((entry) => entry.custom && entry.key === cleanRole)
}

export async function resolveOfficerPlacement(
  event: H3Event,
  scope: PortalScope,
  form: {
    role: string
    scope_level: YouthOfficerScope
    area?: string | null
    zone?: string | null
    branch?: string | null
    is_zone_officer?: boolean
  },
): Promise<OfficerPlacement> {
  const token = await officerToken(event)
  const level = form.scope_level
  const isZoneOfficer = form.is_zone_officer === true && level === 'branch'
  let area: string | null
  let zone: string | null = null
  let branch: string | null = null

  if (level === 'branch') {
    branch = form.branch ?? null
    if (!branch) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Choose the branch for this officer',
        data: { code: 'validation_error', fields: { branch: 'Required' } },
      })
    }
    if (!scope.isArea && !scope.branchIds.includes(branch)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    const res = await directusFetch<{
      data: { id?: string; zone?: string | null; area?: string | null }
    }>(event, `/items/branches/${branch}`, {
      accessToken: token,
      query: { fields: 'id,zone,area' },
    }).catch(() => ({ data: {} as Record<string, unknown> }))
    zone = res.data.zone ? String(res.data.zone) : null
    area = res.data.area ? String(res.data.area) : null
    if (!zone || !area) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'The branch needs both zone and area placement before adding officers',
        data: { code: 'branch_placement_missing' },
      })
    }
  } else if (level === 'zone') {
    zone = form.zone ?? null
    if (!zone) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Choose the zone for this officer',
        data: { code: 'validation_error', fields: { zone: 'Required' } },
      })
    }
    if (!scope.isArea) {
      const zones = await scopeZoneIds(event, scope)
      if (!zones.includes(zone)) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That zone is outside your scope',
          data: { code: 'zone_out_of_scope' },
        })
      }
    }
    const res = await directusFetch<{ data: { area?: string | null } }>(
      event,
      `/items/zones/${zone}`,
      { accessToken: token, query: { fields: 'id,area' } },
    ).catch(() => ({ data: {} as Record<string, unknown> }))
    area = res.data.area ? String(res.data.area) : null
    if (!area) {
      throw createError({
        statusCode: 422,
        statusMessage: 'The zone needs an area placement before adding officers',
        data: { code: 'zone_placement_missing' },
      })
    }
  } else {
    if (!scope.isArea) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only an area administrator can add Area youth officers',
        data: { code: 'area_officer_forbidden' },
      })
    }
    area = form.area ?? scope.areaId ?? null
    if (!area) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Choose the area for this officer',
        data: { code: 'validation_error', fields: { area: 'Required' } },
      })
    }
    if (scope.areaId && area !== scope.areaId) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That area is outside your scope',
        data: { code: 'area_out_of_scope' },
      })
    }
  }

  return {
    scope_level: level,
    role: form.role,
    area,
    zone,
    branch,
    is_zone_officer: isZoneOfficer,
  }
}

export async function assertOfficerConflict(
  event: H3Event,
  scope: PortalScope,
  placement: OfficerPlacement,
  existingId?: string,
): Promise<void> {
  const rows = await fetchAllOfficers(event, scope)
  const active = rows.filter((row) => row.status !== 'inactive')
  const sameRole = (row: Record<string, unknown>) =>
    String(row.role) === placement.role && String(row.id) !== String(existingId ?? '')
  const conflict = (message: string) => {
    throw createError({
      statusCode: 409,
      statusMessage: message,
      data: { code: 'officer_exists' },
    })
  }
  if (placement.scope_level === 'branch') {
    if (
      active.some(
        (row) =>
          sameRole(row) &&
          row.scope_level === 'branch' &&
          String(row.branch) === placement.branch,
      )
    ) {
      conflict('This branch already has an active officer in that role')
    }
    if (placement.is_zone_officer) {
      if (
        active.some(
          (row) =>
            sameRole(row) &&
            String(row.zone) === placement.zone &&
            (row.scope_level === 'zone' ||
              (row.scope_level === 'branch' && row.is_zone_officer === true)),
        )
      ) {
        conflict('A parent zone officer already exists for this role in the zone')
      }
    }
  } else if (placement.scope_level === 'zone') {
    if (
      active.some(
        (row) =>
          sameRole(row) &&
          String(row.zone) === placement.zone &&
          (row.scope_level === 'zone' ||
            (row.scope_level === 'branch' && row.is_zone_officer === true)),
      )
    ) {
      conflict(
        'A zone officer (or parent-zone branch officer) already exists for this role',
      )
    }
  } else if (
    active.some(
      (row) =>
        sameRole(row) &&
        row.scope_level === 'area' &&
        String(row.area) === placement.area,
    )
  ) {
    conflict('This area already has an active officer in that role')
  }
}

export async function officerPerson(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<Record<string, unknown>> {
  const token = await officerToken(event)
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/people',
    {
      accessToken: token,
      query: {
        filter: { id: { _eq: personId } },
        fields: 'id,first_name,last_name,preferred_name,phone,branch',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  const person = res.data[0]
  if (!person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That person was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  if (
    !scope.isArea &&
    (!person.branch || !scope.branchIds.includes(String(person.branch)))
  ) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That person was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  return person
}

export async function assertOfficerHomeBranch(
  event: H3Event,
  scope: PortalScope,
  officerId: string,
  studentBranch: string | null,
): Promise<Record<string, unknown>> {
  const rows = await fetchAllOfficers(event, scope)
  const officer = rows.find((row) => String(row.id) === officerId)
  if (!officer) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That youth officer was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  if (officer.status === 'inactive') {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose an active youth officer',
      data: { code: 'officer_inactive' },
    })
  }
  if (
    studentBranch &&
    officer.scope_level === 'branch' &&
    String(officer.branch ?? '') !== studentBranch
  ) {
    throw createError({
      statusCode: 422,
      statusMessage: "Choose a youth officer from the student's home branch",
      data: {
        code: 'officer_branch_mismatch',
        fields: { home_officer: 'Must be a youth officer at the home branch' },
      },
    })
  }
  return officer
}
