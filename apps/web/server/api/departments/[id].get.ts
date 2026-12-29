import type { Department } from '@afc/shared'
import { normalizeCustomRoles } from '../../utils/department-roles'
import {
  branchNames,
  departmentScopeFilter,
  findScopedItem,
  fullName,
  getPortalScope,
  listItems,
  mergeFilters,
  positionalDepartmentAllows,
  requireCan,
  requirePositionalDepartmentModule,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'

const DEPARTMENT_FIELDS = [
  'id',
  'name',
  'code',
  'department_type',
  'parent_department',
  'branch',
  'zone',
  'area',
  'leader_person',
  'leader_acting',
  'custom_roles',
  'description',
  'status',
  'funds_enabled',
]

const MEMBER_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'gender',
  'phone',
  'branch',
  'membership_status',
  'status',
]

export interface DepartmentMemberRow {
  id: string
  display_name: string
  role: string | null
  phone: string | null
  branch_name: string | null
  /** The member's placement in this department (junction branch/zone). */
  scope_branch_name: string | null
  scope_zone_name: string | null
  membership_status: string
  status: string
  /** Junction status (active / inactive). */
  member_status: string
  joined_at: string | null
}

export interface DepartmentDetail extends Department {
  branch_name: string | null
  zone_name: string | null
  area_name: string | null
  zone_leader_name: string | null
  area_leader_name: string | null
  parent_name: string | null
  children: Array<{
    id: string
    name: string
    department_type: string
    branch_name: string | null
    zone_name: string | null
    area_name: string | null
  }>
  leader_name: string | null
  member_count: number
  members: DepartmentMemberRow[]
}

export default defineEventHandler(async (event): Promise<DepartmentDetail> => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')

  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A department id is required' })
  }
  requirePositionalDepartmentModule(scope, id)

  // Area-wide departments carry a null branch, so the default branch-scoped
  // predicate would hide them from branch staff. The explicit _or keeps the
  // area-wide visibility grant (data-model §2.2) without leaking foreign rows.
  // AFC-566: core reads hit 0020 collections — map a missing/unreadable
  // store to the named error, never a bare 500. Deliberate 4xx (scope 404s)
  // pass through; people/branch enrichment below stays outside the try.
  let department: Record<string, unknown>
  let links: {
    data: {
      id: string | number
      people: string | null
      role: string | null
      joined_at: string | null
      status: string | null
      branch: string | null
      zone: string | null
    }[]
  }
  try {
    department = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'departments',
      id,
      { fields: DEPARTMENT_FIELDS, scope: departmentScopeFilter(scope) },
    )

    links = await listItems<{
      id: string | number
      people: string | null
      role: string | null
      joined_at: string | null
      status: string | null
      branch: string | null
      zone: string | null
    }>(event, scope, 'people_departments', {
      // Active + inactive: inactive rows stay visible so staff can
      // reactivate a former member without re-linking from scratch.
      filter: { departments: { _eq: id } },
      fields: ['id', 'people', 'role', 'joined_at', 'status', 'branch', 'zone'],
      limit: -1,
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0020')
  }

  const canViewMembers = positionalDepartmentAllows(scope, id, 'members')
  const memberCount = links.data.filter((link) => link.status === 'active').length
  const personIds = canViewMembers
    ? [
        ...new Set(
          links.data
            .map((link) => link.people)
            .filter(
              (value): value is string => typeof value === 'string' && value.length > 0,
            ),
        ),
      ]
    : []
  const peopleById = new Map<string, Record<string, unknown>>()
  if (personIds.length > 0) {
    const people = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: mergeFilters(
        { id: { _in: personIds } },
        scope.positionalOnly ? undefined : scopeFilter(scope),
      ),
      fields: MEMBER_FIELDS,
      limit: personIds.length,
    })
    for (const person of people.data) peopleById.set(String(person.id), person)
  }
  const linkByPerson = new Map<string, (typeof links.data)[number]>()
  for (const link of links.data) {
    if (link.people) linkByPerson.set(String(link.people), link)
  }

  const names = await branchNames(event, scope)
  const zoneNames = new Map<string, string>()
  const areaNames = new Map<string, string>()
  try {
    const [zoneRows, areaRows] = await Promise.all([
      listItems<{ id: string | number; name: string }>(event, scope, 'zones', {
        fields: ['id', 'name'],
        limit: -1,
      }),
      listItems<{ id: string | number; name: string }>(event, scope, 'areas', {
        fields: ['id', 'name'],
        limit: -1,
      }),
    ])
    for (const zone of zoneRows.data) zoneNames.set(String(zone.id), zone.name)
    for (const area of areaRows.data) areaNames.set(String(area.id), area.name)
  } catch {
    // Labels only.
  }
  const members: DepartmentMemberRow[] = []
  for (const [personId, person] of peopleById) {
    const link = linkByPerson.get(personId)
    if (!link) continue
    members.push({
      id: personId,
      display_name: fullName(
        person.first_name as string | null,
        person.last_name as string | null,
        person.preferred_name as string | null | undefined,
      ),
      role:
        link.role != null && String(link.role).trim() !== '' ? String(link.role) : null,
      phone: (person.phone as string | null) ?? null,
      branch_name: person.branch ? (names.get(String(person.branch)) ?? null) : null,
      membership_status: String(person.membership_status ?? ''),
      status: String(person.status ?? ''),
      member_status: String(link.status ?? 'active'),
      joined_at: link.joined_at,
      scope_branch_name: link.branch ? (names.get(String(link.branch)) ?? null) : null,
      scope_zone_name: link.zone ? (zoneNames.get(String(link.zone)) ?? null) : null,
    })
  }
  members.sort((a, b) => a.display_name.localeCompare(b.display_name))

  // Effective leader for Minister/Pastor units (pastor doubles as leader).
  const isPastorMinistry =
    /^MINISTERS|^PASTORS/i.test(String(department.code ?? '')) ||
    /^minister\b|^pastor\b/i.test(String(department.name ?? ''))
  if (!department.leader_person && isPastorMinistry) {
    try {
      if (department.branch) {
        const branch = await listItems<{ pastor: string | null }>(
          event,
          scope,
          'branches',
          {
            filter: { id: { _eq: String(department.branch) } },
            fields: ['pastor'],
            limit: 1,
          },
        )
        if (branch.data[0]?.pastor) department.leader_person = branch.data[0].pastor
      } else if (department.zone) {
        const zone = await listItems<{ leader: string | null }>(event, scope, 'zones', {
          filter: { id: { _eq: String(department.zone) } },
          fields: ['leader'],
          limit: 1,
        })
        if (zone.data[0]?.leader) department.leader_person = zone.data[0].leader
      } else if (department.area) {
        const area = await listItems<{ overseer: string | null }>(event, scope, 'areas', {
          filter: { id: { _eq: String(department.area) } },
          fields: ['overseer'],
          limit: 1,
        })
        if (area.data[0]?.overseer) department.leader_person = area.data[0].overseer
      }
    } catch {
      // Leader pointer enrichment only.
    }
  }
  let leaderName: string | null = null
  if (department.leader_person) {
    const leader = peopleById.get(String(department.leader_person))
    if (leader) {
      leaderName = fullName(
        leader.first_name as string | null,
        leader.last_name as string | null,
        leader.preferred_name as string | null | undefined,
      )
    } else {
      const leaderRows = await listItems<Record<string, unknown>>(
        event,
        scope,
        'people',
        {
          filter: mergeFilters(
            { id: { _eq: String(department.leader_person) } },
            scope.positionalOnly ? undefined : scopeFilter(scope),
          ),
          fields: ['id', 'first_name', 'last_name', 'preferred_name'],
          limit: 1,
        },
      )
      const found = leaderRows.data[0]
      if (found) {
        leaderName = fullName(
          found.first_name as string | null,
          found.last_name as string | null,
          found.preferred_name as string | null | undefined,
        )
      }
    }
  }

  if (!leaderName) {
    const junctionLeader = members.find((m) => m.role === 'leader')
    if (junctionLeader) leaderName = junctionLeader.display_name
  }

  // Parent (level above) + children (levels below) for cross-level links.
  let parentName: string | null = null
  const parentId = department.parent_department
    ? String(department.parent_department)
    : null
  const children: DepartmentDetail['children'] = []
  try {
    if (parentId) {
      const parents = await listItems<{ id: string | number; name: string }>(
        event,
        scope,
        'departments',
        {
          filter: mergeFilters({ id: { _eq: parentId } }, departmentScopeFilter(scope)),
          fields: ['id', 'name'],
          limit: 1,
        },
      )
      parentName = parents.data[0]?.name ?? null
    }
    const childRows = await listItems<Record<string, unknown>>(
      event,
      scope,
      'departments',
      {
        filter: mergeFilters(
          { parent_department: { _eq: id } },
          departmentScopeFilter(scope),
        ),
        fields: ['id', 'name', 'department_type', 'branch', 'zone', 'area'],
        sort: 'name',
        limit: -1,
      },
    )
    for (const child of childRows.data) {
      children.push({
        id: String(child.id),
        name: String(child.name ?? ''),
        department_type: String(child.department_type ?? ''),
        branch_name: child.branch ? (names.get(String(child.branch)) ?? null) : null,
        zone_name: child.zone ? (zoneNames.get(String(child.zone)) ?? null) : null,
        area_name: child.area ? (areaNames.get(String(child.area)) ?? null) : null,
      })
    }
  } catch {
    // Links are navigation aids; the department itself already loaded.
  }

  let zoneLeaderName: string | null = null
  let areaLeaderName: string | null = null
  let zoneIdForRow = department.zone ? String(department.zone) : null
  let areaIdForRow = department.area ? String(department.area) : null
  if (department.branch) {
    try {
      const br = await listItems<{ zone: string | null; area: string | null }>(
        event,
        scope,
        'branches',
        {
          filter: { id: { _eq: String(department.branch) } },
          fields: ['zone', 'area'],
          limit: 1,
        },
      )
      zoneIdForRow = zoneIdForRow ?? (br.data[0]?.zone ? String(br.data[0].zone) : null)
      areaIdForRow = areaIdForRow ?? (br.data[0]?.area ? String(br.data[0].area) : null)
    } catch {
      // Labels only.
    }
  }
  if (zoneIdForRow) {
    try {
      const zone = await listItems<{ name: string; leader: string | null }>(
        event,
        scope,
        'zones',
        { filter: { id: { _eq: zoneIdForRow } }, fields: ['name', 'leader'], limit: 1 },
      )
      if (zone.data[0]) {
        zoneNames.set(zoneIdForRow, zone.data[0].name)
        if (zone.data[0].leader) {
          const leaderRow = await listItems<Record<string, unknown>>(
            event,
            scope,
            'people',
            {
              filter: { id: { _eq: String(zone.data[0].leader) } },
              fields: ['id', 'first_name', 'last_name', 'preferred_name'],
              limit: 1,
            },
          )
          const found = leaderRow.data[0]
          if (found) {
            zoneLeaderName = fullName(
              found.first_name as string | null,
              found.last_name as string | null,
              found.preferred_name as string | null | undefined,
            )
          }
        }
      }
    } catch {
      // Labels only.
    }
  }
  if (areaIdForRow) {
    try {
      const area = await listItems<{ name: string; overseer: string | null }>(
        event,
        scope,
        'areas',
        { filter: { id: { _eq: areaIdForRow } }, fields: ['name', 'overseer'], limit: 1 },
      )
      if (area.data[0]) {
        areaNames.set(areaIdForRow, area.data[0].name)
        if (area.data[0].overseer) {
          const leaderRow = await listItems<Record<string, unknown>>(
            event,
            scope,
            'people',
            {
              filter: { id: { _eq: String(area.data[0].overseer) } },
              fields: ['id', 'first_name', 'last_name', 'preferred_name'],
              limit: 1,
            },
          )
          const found = leaderRow.data[0]
          if (found) {
            areaLeaderName = fullName(
              found.first_name as string | null,
              found.last_name as string | null,
              found.preferred_name as string | null | undefined,
            )
          }
        }
      }
    } catch {
      // Labels only.
    }
  }

  return {
    ...(department as unknown as Department),
    id: String(department.id),
    custom_roles: normalizeCustomRoles(department.custom_roles),
    branch_name: department.branch
      ? (names.get(String(department.branch)) ?? null)
      : null,
    zone_name: zoneIdForRow ? (zoneNames.get(zoneIdForRow) ?? null) : null,
    area_name: areaIdForRow ? (areaNames.get(areaIdForRow) ?? null) : null,
    zone_leader_name: zoneLeaderName,
    area_leader_name: areaLeaderName,
    parent_name: parentName,
    children,
    leader_name: leaderName,
    member_count: memberCount,
    members,
  }
})
