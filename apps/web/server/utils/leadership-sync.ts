import type { H3Event } from 'h3'
import type { PortalScope } from './portal'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

/**
 * Leadership role side-effects (Dec 2026):
 * - Youth Leader assignments sync the Youth Officials register (church
 *   leadership is authoritative; an existing branch youth leader can be
 *   borrowed as the parent-zone officer via is_zone_officer).
 * - Configured roles such as AVS/Outreach Head stay linked to the matching
 *   department leader/membership; department leader edits sync back.
 */

export interface LeadershipPlacement {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  branch: string | null
  zone: string | null
  area: string | null
  unit_branch: string | null
  unit_zone: string | null
  unit_area: string | null
}

interface DepartmentSyncRow {
  id: string
  name?: string | null
  code?: string | null
  department_type?: string | null
  branch?: string | null
  zone?: string | null
  area?: string | null
  leader_person?: string | null
  leader_acting?: boolean | null
  status?: string | null
}

interface YouthOfficerSyncRow {
  id: string
  person?: string | null
  role?: string | null
  scope_level?: string | null
  area?: string | null
  zone?: string | null
  branch?: string | null
  is_zone_officer?: boolean | null
  status?: string | null
}

async function syncToken(event: H3Event, scope: PortalScope): Promise<string> {
  try {
    const admin = await directusAdminToken(event)
    if (admin) return admin
  } catch {
    // Fall back to the caller's token when the admin credential is absent.
  }
  return scope.token
}

const POSITION_DEPARTMENT_MATCHERS: Record<
  string,
  (department: DepartmentSyncRow) => boolean
> = {
  avs_outreach_head: (d) =>
    /(^|\b)avs\b/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'outreach',
  usher: (d) =>
    /usher/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'ushering',
  music: (d) =>
    /music|chorister/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'music',
  welfare: (d) =>
    /welfare/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'welfare',
  youth_leader: (d) =>
    /youth/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'youth',
  security: (d) =>
    /security/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'security',
  sanitation: (d) =>
    /sanitation|clean/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    String(d.department_type ?? '') === 'sanitation',
  elementary_superintendent: (d) =>
    /elementary|children/i.test(`${d.code ?? ''} ${d.name ?? ''}`) ||
    ['children', 'elementary'].includes(String(d.department_type ?? '')),
}

export function departmentMatcherForPosition(
  positionKey: string,
): ((department: DepartmentSyncRow) => boolean) | null {
  return POSITION_DEPARTMENT_MATCHERS[positionKey] ?? null
}

function positionKeyForDepartment(department: DepartmentSyncRow): string | null {
  for (const [key, matcher] of Object.entries(POSITION_DEPARTMENT_MATCHERS)) {
    if (matcher(department)) return key
  }
  return null
}

export async function departmentsForPlacement(
  event: H3Event,
  scope: PortalScope,
  placement: LeadershipPlacement,
): Promise<DepartmentSyncRow[]> {
  const token = await syncToken(event, scope)
  const res = await directusFetch<{ data: DepartmentSyncRow[] }>(
    event,
    '/items/departments',
    {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields:
          'id,name,code,department_type,branch,zone,area,leader_person,leader_acting,status',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as DepartmentSyncRow[] }))
  return (res.data ?? []).filter((department) => {
    if (placement.scope_type === 'branch') {
      return String(department.branch ?? '') === placement.scope_id
    }
    if (placement.scope_type === 'zone') {
      return String(department.zone ?? '') === placement.scope_id
    }
    return (
      String(department.area ?? '') === placement.scope_id &&
      !department.branch &&
      !department.zone
    )
  })
}

const isActiveYouthOfficer = (row: YouthOfficerSyncRow): boolean =>
  row.status === 'active' || row.status === 'acting'

/**
 * Make the Youth Officials register reflect the church leadership Youth
 * Leader appointment for one scope. Branch/zone/area roles all map to the
 * youth_officers `youth_leader` office; a branch youth leader in the zone
 * can be borrowed as the zone officer through `is_zone_officer`.
 */
export async function syncYouthLeaderRole(
  event: H3Event,
  scope: PortalScope,
  placement: LeadershipPlacement,
  personId: string | null,
  acting: boolean,
): Promise<void> {
  const token = await syncToken(event, scope)
  const res = await directusFetch<{ data: YouthOfficerSyncRow[] }>(
    event,
    '/items/youth_officers',
    {
      accessToken: token,
      query: {
        fields: 'id,person,role,scope_level,area,zone,branch,is_zone_officer,status',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as YouthOfficerSyncRow[] }))
  const rows = res.data ?? []
  const now = new Date().toISOString()
  const patchOfficer = async (
    id: string,
    body: Record<string, unknown>,
  ): Promise<void> => {
    await directusFetch(event, `/items/youth_officers/${id}`, {
      method: 'PATCH',
      accessToken: token,
      body: { ...body, updated_at: now },
    })
  }
  const createOfficer = async (body: Record<string, unknown>): Promise<void> => {
    await directusFetch(event, '/items/youth_officers', {
      method: 'POST',
      accessToken: token,
      body: {
        role: 'youth_leader',
        notes: 'Synced from church leadership role',
        created_by: scope.session.user.id,
        created_at: now,
        updated_at: now,
        ...body,
      },
    })
  }

  // End or un-double other active holders in this scope.
  for (const row of rows) {
    if (row.role !== 'youth_leader' || !isActiveYouthOfficer(row)) continue
    if (personId && String(row.person ?? '') === personId) continue
    if (placement.scope_type === 'branch') {
      if (
        row.scope_level === 'branch' &&
        String(row.branch ?? '') === placement.scope_id
      ) {
        await patchOfficer(String(row.id), { status: 'inactive' })
      }
    } else if (placement.scope_type === 'zone') {
      if (row.scope_level === 'zone' && String(row.zone ?? '') === placement.scope_id) {
        await patchOfficer(String(row.id), { status: 'inactive' })
      } else if (
        row.scope_level === 'branch' &&
        String(row.zone ?? '') === placement.scope_id &&
        row.is_zone_officer === true
      ) {
        await patchOfficer(String(row.id), { is_zone_officer: false })
      }
    } else if (
      row.scope_level === 'area' &&
      String(row.area ?? '') === placement.scope_id
    ) {
      await patchOfficer(String(row.id), { status: 'inactive' })
    }
  }
  if (!personId) return

  const status = acting ? 'acting' : 'active'
  if (placement.scope_type === 'branch') {
    const existing = rows.find(
      (row) =>
        row.role === 'youth_leader' &&
        row.scope_level === 'branch' &&
        String(row.branch ?? '') === placement.scope_id &&
        String(row.person ?? '') === personId,
    )
    if (existing) {
      await patchOfficer(String(existing.id), {
        status,
        area: placement.unit_area,
        zone: placement.unit_zone,
        branch: placement.unit_branch,
      })
    } else {
      await createOfficer({
        person: personId,
        scope_level: 'branch',
        area: placement.unit_area,
        zone: placement.unit_zone,
        branch: placement.unit_branch,
        is_zone_officer: false,
        status,
      })
    }
    return
  }
  if (placement.scope_type === 'zone') {
    const branchDouble = rows.find(
      (row) =>
        row.role === 'youth_leader' &&
        row.scope_level === 'branch' &&
        String(row.zone ?? '') === placement.scope_id &&
        String(row.person ?? '') === personId &&
        isActiveYouthOfficer(row),
    )
    if (branchDouble) {
      // Borrow the constituted branch officer as the parent-zone officer.
      await patchOfficer(String(branchDouble.id), { is_zone_officer: true })
      const duplicateZone = rows.find(
        (row) =>
          row.role === 'youth_leader' &&
          row.scope_level === 'zone' &&
          String(row.zone ?? '') === placement.scope_id &&
          String(row.person ?? '') === personId &&
          isActiveYouthOfficer(row),
      )
      if (duplicateZone) {
        await patchOfficer(String(duplicateZone.id), { status: 'inactive' })
      }
      return
    }
    const existing = rows.find(
      (row) =>
        row.role === 'youth_leader' &&
        row.scope_level === 'zone' &&
        String(row.zone ?? '') === placement.scope_id &&
        String(row.person ?? '') === personId,
    )
    if (existing) {
      await patchOfficer(String(existing.id), {
        status,
        area: placement.unit_area,
        zone: placement.unit_zone,
        branch: null,
        is_zone_officer: false,
      })
    } else {
      await createOfficer({
        person: personId,
        scope_level: 'zone',
        area: placement.unit_area,
        zone: placement.unit_zone,
        branch: null,
        is_zone_officer: false,
        status,
      })
    }
    return
  }
  const existingArea = rows.find(
    (row) =>
      row.role === 'youth_leader' &&
      row.scope_level === 'area' &&
      String(row.area ?? '') === placement.scope_id &&
      String(row.person ?? '') === personId,
  )
  if (existingArea) {
    await patchOfficer(String(existingArea.id), {
      status,
      area: placement.unit_area,
      zone: null,
      branch: null,
      is_zone_officer: false,
    })
  } else {
    await createOfficer({
      person: personId,
      scope_level: 'area',
      area: placement.unit_area,
      zone: null,
      branch: null,
      is_zone_officer: false,
      status,
    })
  }
}

/**
 * Keep matching department leader pointers/memberships in step with a
 * configured leadership role (e.g. AVS/Outreach Head -> AVS department).
 */
export async function syncDepartmentsForLeadershipRole(
  event: H3Event,
  scope: PortalScope,
  placement: LeadershipPlacement,
  positionKey: string,
  personId: string | null,
  acting: boolean,
): Promise<Array<{ id: string; name: string }>> {
  const matcher = departmentMatcherForPosition(positionKey)
  if (!matcher) return []
  const token = await syncToken(event, scope)
  const departments = (await departmentsForPlacement(event, scope, placement)).filter(
    matcher,
  )
  const today = new Date().toISOString().slice(0, 10)
  const updated: Array<{ id: string; name: string }> = []
  for (const department of departments) {
    const deptId = String(department.id)
    await directusFetch(event, `/items/departments/${deptId}`, {
      method: 'PATCH',
      accessToken: token,
      body: {
        leader_person: personId,
        leader_acting: personId ? acting : false,
      },
    })
    const links = await directusFetch<{
      data: Array<{
        id: string
        people?: string | null
        role?: string | null
        status?: string | null
      }>
    }>(event, '/items/people_departments', {
      accessToken: token,
      query: {
        filter: {
          _and: [{ departments: { _eq: deptId } }, { status: { _eq: 'active' } }],
        },
        fields: 'id,people,role,status',
        limit: -1,
      },
    }).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const link of links.data ?? []) {
      if (
        link.role === 'leader' &&
        String(link.people ?? '') !== String(personId ?? '')
      ) {
        await directusFetch(event, `/items/people_departments/${String(link.id)}`, {
          method: 'PATCH',
          accessToken: token,
          body: { role: 'member' },
        })
      }
    }
    if (personId) {
      const existing = await directusFetch<{
        data: Array<{ id: string; status?: string | null }>
      }>(event, '/items/people_departments', {
        accessToken: token,
        query: {
          filter: {
            _and: [{ departments: { _eq: deptId } }, { people: { _eq: personId } }],
          },
          fields: 'id,status',
          limit: 1,
        },
      }).catch(() => ({ data: [] as Array<{ id: string; status?: string | null }> }))
      const linkBranch =
        (department.branch ? String(department.branch) : null) ??
        placement.unit_branch ??
        null
      const linkZone =
        (department.zone ? String(department.zone) : null) ?? placement.unit_zone ?? null
      if (existing.data?.[0]) {
        await directusFetch(
          event,
          `/items/people_departments/${String(existing.data[0].id)}`,
          {
            method: 'PATCH',
            accessToken: token,
            body: {
              status: 'active',
              role: 'leader',
              branch: linkBranch,
              zone: linkZone,
            },
          },
        )
      } else {
        await directusFetch(event, '/items/people_departments', {
          method: 'POST',
          accessToken: token,
          body: {
            departments: deptId,
            people: personId,
            role: 'leader',
            joined_at: today,
            status: 'active',
            branch: linkBranch,
            zone: linkZone,
          },
        })
      }
    }
    updated.push({ id: deptId, name: String(department.name ?? '') })
  }
  return updated
}

/**
 * Reverse link: when a department leader changes on the departments surface,
 * update the matching leadership role appointment for the department's scope.
 */
export async function syncLeadershipFromDepartment(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string | null,
): Promise<void> {
  const token = await syncToken(event, scope)
  const deptRes = await directusFetch<{ data: DepartmentSyncRow | null }>(
    event,
    `/items/departments/${departmentId}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,name,code,department_type,branch,zone,area,leader_person,leader_acting,status',
      },
    },
  ).catch(() => ({ data: null }))
  const department = deptRes.data
  if (!department) return
  const positionKey = positionKeyForDepartment(department)
  if (!positionKey) return
  const scopeType = department.branch
    ? 'branch'
    : department.zone
      ? 'zone'
      : department.area
        ? 'area'
        : null
  if (!scopeType) return
  const scopeId = String(
    scopeType === 'branch'
      ? department.branch
      : scopeType === 'zone'
        ? department.zone
        : department.area,
  )
  const positions = await directusFetch<{
    data: Array<{ id: string; key: string; is_active?: boolean | null }>
  }>(event, '/items/leadership_positions', {
    accessToken: token,
    query: {
      filter: { key: { _eq: positionKey } },
      fields: 'id,key,is_active',
      limit: 1,
    },
  }).catch(() => ({
    data: [] as Array<{ id: string; key: string; is_active?: boolean | null }>,
  }))
  const position = positions.data?.[0]
  if (!position || position.is_active === false) return
  const scopeFilter =
    scopeType === 'branch'
      ? { branch: { _eq: scopeId } }
      : scopeType === 'zone'
        ? { zone: { _eq: scopeId } }
        : { area: { _eq: scopeId } }
  const current = await directusFetch<{
    data: Array<{ id: string; person?: string | null }>
  }>(event, '/items/leadership_appointments', {
    accessToken: token,
    query: {
      filter: {
        _and: [
          { status: { _eq: 'current' } },
          { position: { _eq: position.id } },
          { scope_type: { _eq: scopeType } },
          scopeFilter,
        ],
      },
      fields: 'id,person',
      limit: -1,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; person?: string | null }> }))
  const rows = current.data ?? []
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const nowIso = now.toISOString()
  if (!personId) {
    for (const row of rows) {
      await directusFetch(event, `/items/leadership_appointments/${String(row.id)}`, {
        method: 'PATCH',
        accessToken: token,
        body: { status: 'ended', ended_at: today, updated_at: nowIso },
      })
    }
    return
  }
  if (rows.some((row) => String(row.person ?? '') === personId)) return
  for (const row of rows) {
    await directusFetch(event, `/items/leadership_appointments/${String(row.id)}`, {
      method: 'PATCH',
      accessToken: token,
      body: { status: 'ended', ended_at: today, updated_at: nowIso },
    })
  }
  await directusFetch(event, '/items/leadership_appointments', {
    method: 'POST',
    accessToken: token,
    body: {
      person: personId,
      position: position.id,
      scope_type: scopeType,
      branch: scopeType === 'branch' ? scopeId : null,
      zone: scopeType === 'zone' ? scopeId : null,
      area: scopeType === 'area' ? scopeId : null,
      status: 'current',
      started_at: today,
      created_by: scope.session.user.id,
      acting: department.leader_acting === true,
      notes: null,
    },
  })
}
