import type { Department } from '@afc/shared'
import {
  branchNames,
  departmentScopeFilter,
  fullName,
  getPortalScope,
  listItems,
  mergeFilters,
  positionalDepartmentIds,
  requireCan,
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
  'custom_roles',
  'description',
  'status',
  'funds_enabled',
]

export interface DepartmentRow extends Department {
  branch_name: string | null
  parent_name: string | null
  leader_name: string | null
  zone_leader_name: string | null
  area_leader_name: string | null
  member_count: number
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'departments', 'read')

  const query = getQuery(event)
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  const zone = typeof query.zone === 'string' ? query.zone : undefined
  const area = typeof query.area === 'string' ? query.area : undefined
  const departmentType =
    typeof query.department_type === 'string' ? query.department_type : undefined
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 25))
  const status =
    query.status === 'all'
      ? undefined
      : query.status === 'inactive'
        ? 'inactive'
        : 'active'

  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  // AFC-593: zone/area narrowing fails closed like the branch narrowing
  // above -- an explicit level outside the caller's grants is a 403, never
  // an empty-but-200 that hides a scope hole.
  if (zone && !scope.isArea && !scope.zoneIds.includes(zone)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That zone is outside your scope',
      data: { code: 'zone_out_of_scope' },
    })
  }
  if (area && !scope.isArea && scope.areaId !== area) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }

  // AFC-566: the two reads below hit 0020 collections. A missing table and
  // a missing read grant both arrive as DirectusAuthError, which without a
  // mapping is a bare 500 — throw the named store error instead so the UI
  // can explain it. Deliberate 4xx (scope 404s, Directus-mapped client
  // errors) pass through untouched; only an unreadable store is renamed.
  // The people/branch enrichment after this block stays outside the try so a
  // snapshot-table failure never masquerades as pending 0020.
  let result: {
    data: Record<string, unknown>[]
    meta: { total: number; page: number; limit: number }
  }
  // Hierarchy rollup (Dec 2026): an explicit zone/area filter includes
  // branch departments inside it (single-scope rows carry branch only,
  // zone rows carry zone, area rows carry area), resolved branch-side.
  let rollupBranchIds: string[] | undefined
  if (!branch && (zone || area)) {
    try {
      const branchRows = await listItems<{ id: string | number }>(
        event,
        scope,
        'branches',
        {
          filter: mergeFilters(
            zone ? { zone: { _eq: zone } } : undefined,
            area ? { area: { _eq: area } } : undefined,
          ),
          fields: ['id'],
          limit: -1,
        },
      )
      rollupBranchIds = branchRows.data.map((b) => String(b.id))
    } catch {
      rollupBranchIds = []
    }
  }
  const positionalIds = positionalDepartmentIds(scope)
  const positionalIdFilter = positionalIds
    ? positionalIds.length > 0
      ? { id: { _in: positionalIds } }
      : { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
    : undefined
  const levelFilter = branch
    ? { branch: { _eq: branch } }
    : zone
      ? {
          _or: [
            { zone: { _eq: zone } },
            ...(rollupBranchIds && rollupBranchIds.length > 0
              ? [{ branch: { _in: rollupBranchIds } }]
              : []),
          ],
        }
      : area
        ? {
            _or: [
              { area: { _eq: area } },
              ...(rollupBranchIds && rollupBranchIds.length > 0
                ? [{ branch: { _in: rollupBranchIds } }]
                : []),
            ],
          }
        : departmentScopeFilter(scope)

  const counts = new Map<string, number>()
  try {
    result = await listItems<Record<string, unknown>>(event, scope, 'departments', {
      filter: mergeFilters(
        status ? { status: { _eq: status } } : undefined,
        departmentType ? { department_type: { _eq: departmentType } } : undefined,
        levelFilter,
        positionalIdFilter,
      ),
      fields: DEPARTMENT_FIELDS,
      sort: 'name',
      limit,
      page,
      search: search || undefined,
    })

    const ids = result.data.map((row) => String(row.id))
    if (ids.length > 0) {
      const links = await listItems<{
        id: string | number
        departments: string | null
      }>(event, scope, 'people_departments', {
        filter: {
          _and: [{ departments: { _in: ids } }, { status: { _eq: 'active' } }],
        },
        fields: ['id', 'departments'],
        limit: -1,
      })
      for (const link of links.data) {
        if (!link.departments) continue
        const key = String(link.departments)
        counts.set(key, (counts.get(key) ?? 0) + 1)
      }
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_store', '0020')
  }

  // Junction-leader fallback: stamp leader_person from the junction when
  // the column was never set (linked via members), so the name resolution
  // below names them in the list.
  try {
    const missing = result.data
      .filter((row) => !row.leader_person)
      .map((row) => String(row.id))
    if (missing.length > 0) {
      const links = await listItems<{
        departments: string | null
        people: string | null
      }>(event, scope, 'people_departments', {
        filter: {
          _and: [
            { departments: { _in: missing } },
            { role: { _eq: 'leader' } },
            { status: { _eq: 'active' } },
          ],
        },
        fields: ['departments', 'people'],
        limit: -1,
      })
      const byDept = new Map<string, string>()
      for (const link of links.data) {
        if (link.departments && link.people && !byDept.has(String(link.departments))) {
          byDept.set(String(link.departments), String(link.people))
        }
      }
      for (const row of result.data) {
        const hit = byDept.get(String(row.id))
        if (!row.leader_person && hit) row.leader_person = hit
      }
    }
  } catch {
    // Fallback only; column leaders still hold.
  }

  const names = await branchNames(event, scope)
  const zoneNames = new Map<string, string>()
  const zoneLeaders = new Map<string, string>()
  const areaNames = new Map<string, string>()
  const areaOverseers = new Map<string, string>()
  const branchMeta = new Map<
    string,
    { zone: string | null; area: string | null; pastor: string | null }
  >()
  try {
    const [branchRows, zoneRows, areaRows] = await Promise.all([
      listItems<{
        id: string | number
        zone: string | null
        area: string | null
        pastor: string | null
      }>(event, scope, 'branches', {
        fields: ['id', 'zone', 'area', 'pastor'],
        limit: -1,
      }),
      listItems<{ id: string | number; name: string; leader: string | null }>(
        event,
        scope,
        'zones',
        {
          fields: ['id', 'name', 'leader'],
          limit: -1,
        },
      ),
      listItems<{ id: string | number; name: string; overseer: string | null }>(
        event,
        scope,
        'areas',
        {
          fields: ['id', 'name', 'overseer'],
          limit: -1,
        },
      ),
    ])
    for (const branch of branchRows.data) {
      branchMeta.set(String(branch.id), {
        zone: branch.zone ? String(branch.zone) : null,
        area: branch.area ? String(branch.area) : null,
        pastor: branch.pastor ? String(branch.pastor) : null,
      })
    }
    for (const zone of zoneRows.data) {
      zoneNames.set(String(zone.id), zone.name)
      if (zone.leader) zoneLeaders.set(String(zone.id), String(zone.leader))
    }
    for (const area of areaRows.data) {
      areaNames.set(String(area.id), area.name)
      if (area.overseer) areaOverseers.set(String(area.id), String(area.overseer))
    }
  } catch {
    // Names are labels only; ids still differentiate the level.
  }

  // Pastors double as leaders for Minister (and Pastor) units; fill the
  // branch/zone/area pastor pointer when no explicit leader column is set.
  const isPastorMinistry = (row: Record<string, unknown>): boolean =>
    /^MINISTERS|^PASTORS/i.test(String(row.code ?? '')) ||
    /^minister\b|^pastor\b/i.test(String(row.name ?? ''))
  for (const row of result.data) {
    const branchId = row.branch ? String(row.branch) : null
    const meta = branchId ? branchMeta.get(branchId) : undefined
    if (meta) {
      if (!row.zone && meta.zone) row.zone = meta.zone
      if (!row.area && meta.area) row.area = meta.area
    }
    if (!row.leader_person && isPastorMinistry(row)) {
      if (meta?.pastor) {
        row.leader_person = meta.pastor
      } else if (row.zone && zoneLeaders.get(String(row.zone))) {
        row.leader_person = zoneLeaders.get(String(row.zone))!
      } else if (row.area && areaOverseers.get(String(row.area))) {
        row.leader_person = areaOverseers.get(String(row.area))!
      }
    }
  }

  const leaderIds = [
    ...new Set(
      [
        ...result.data.map((row) => row.leader_person),
        ...zoneLeaders.values(),
        ...[...branchMeta.values()].map((meta) => meta.pastor),
        ...areaOverseers.values(),
      ].filter((value): value is string => typeof value === 'string' && value.length > 0),
    ),
  ]
  const leaderNames = new Map<string, string>()
  if (leaderIds.length > 0) {
    const leaders = await listItems<Record<string, unknown>>(event, scope, 'people', {
      filter: mergeFilters(
        { id: { _in: leaderIds } },
        scope.positionalOnly ? undefined : scopeFilter(scope),
      ),
      fields: ['id', 'first_name', 'last_name', 'preferred_name'],
      limit: leaderIds.length,
    })
    for (const leader of leaders.data) {
      leaderNames.set(
        String(leader.id),
        fullName(
          leader.first_name as string | null,
          leader.last_name as string | null,
          leader.preferred_name as string | null | undefined,
        ),
      )
    }
  }
  const parentIds = [
    ...new Set(
      result.data
        .map((row) => (row as { parent_department?: string | null }).parent_department)
        .filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
    ),
  ]
  const parentNames = new Map<string, string>()
  if (parentIds.length > 0) {
    try {
      const parents = await listItems<{ id: string | number; name: string }>(
        event,
        scope,
        'departments',
        {
          filter: mergeFilters(
            { id: { _in: parentIds } },
            departmentScopeFilter(scope),
            positionalIdFilter,
          ),
          fields: ['id', 'name'],
          limit: parentIds.length,
        },
      )
      for (const parent of parents.data) parentNames.set(String(parent.id), parent.name)
    } catch {
      // Parent name is a label only; the link id still resolves on the detail page.
    }
  }

  const rows: DepartmentRow[] = result.data.map((row) => {
    const meta = row.branch ? branchMeta.get(String(row.branch)) : undefined
    const zoneId = row.zone ? String(row.zone) : (meta?.zone ?? null)
    const areaId = row.area ? String(row.area) : (meta?.area ?? null)
    return {
      ...(row as unknown as Department),
      id: String(row.id),
      branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
      zone_name: zoneId ? (zoneNames.get(zoneId) ?? null) : null,
      area_name: areaId ? (areaNames.get(areaId) ?? null) : null,
      zone_leader_name: zoneId
        ? (leaderNames.get(zoneLeaders.get(zoneId) ?? '') ?? null)
        : null,
      area_leader_name: areaId
        ? (leaderNames.get(areaOverseers.get(areaId) ?? '') ?? null)
        : null,
      parent_name: row.parent_department
        ? (parentNames.get(String(row.parent_department)) ?? null)
        : null,
      leader_name: row.leader_person
        ? (leaderNames.get(String(row.leader_person)) ?? null)
        : null,
      member_count: counts.get(String(row.id)) ?? 0,
    }
  })

  return {
    data: rows,
    meta: {
      total: result.meta.total,
      page,
      limit,
    },
  }
})
