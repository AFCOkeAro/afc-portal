import type { H3Event } from 'h3'
import { OUTREACH_LOCATION_CATEGORY_LABELS, OUTREACH_VISITING_DAYS } from '@afc/shared'
import {
  branchNames,
  fullName,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  resolveZoneAreaBranchIds,
  scopeFilter,
  scopeZoneIds,
  throwStoreUnavailable,
  type PortalScope,
} from './portal'

export type AvsCategoryKey = 'minister' | 'teacher' | 'avs'

interface RawLocation {
  id: string
  branch: string | null
  zone: string | null
  name: string
  category: string
  address: string | null
  ownership: string
  contact_name: string | null
  contact_phone: string | null
  visiting_days: string | null
  notes: string | null
  status: string | null
  created_at: string | null
}

interface RawPerson {
  id: string
  first_name: string | null
  last_name: string | null
  preferred_name: string | null
  branch: string | null
  status: string | null
  worker_roles: unknown
}

interface RawLink {
  id: string
  location: string | null
  person: string | null
  created_at: string | null
}

const CARE_PREFIX: Record<AvsCategoryKey, RegExp> = {
  minister: /^minister(\s|$|\()/i,
  teacher: /^teacher(\s|$|\()/i,
  avs: /^avs(\s|$|\()/i,
}

function emptyCategorySet(): Record<AvsCategoryKey, Set<string>> {
  return { minister: new Set(), teacher: new Set(), avs: new Set() }
}

function personName(row: RawPerson): string {
  return fullName(row.first_name, row.last_name, row.preferred_name)
}

function personHasWorkerRole(person: RawPerson, category: AvsCategoryKey): boolean {
  const roles = Array.isArray(person.worker_roles)
    ? (person.worker_roles as unknown[]).map((entry) => String(entry).trim())
    : []
  return roles.some((entry) => CARE_PREFIX[category].test(entry))
}

function quarterFromQuery(raw: unknown): {
  period: string
  startIso: string
  endIso: string
  label: string
} {
  const now = new Date()
  const defaultPeriod = `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`
  const value =
    typeof raw === 'string' && raw.trim() !== ''
      ? raw.trim().toUpperCase()
      : defaultPeriod
  const match = /^(\d{4})-Q([1-4])$/.exec(value)
  if (!match) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Quarter must look like 2026-Q4',
      data: { code: 'validation_error', fields: { quarter: 'Use YYYY-Q1…Q4' } },
    })
  }
  const year = Number(match[1])
  const quarter = Number(match[2])
  const startMonth = (quarter - 1) * 3
  const start = new Date(Date.UTC(year, startMonth, 1))
  const end = new Date(Date.UTC(year, startMonth + 3, 1))
  return {
    period: `${year}-Q${quarter}`,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    label: `Q${quarter} ${year}`,
  }
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

async function resolveAvsBranchIds(
  event: H3Event,
  scope: PortalScope,
  query: Record<string, unknown>,
): Promise<{
  branch: string | null
  zone: string | null
  area: string | null
  branchIds: string[] | null
}> {
  const branch = readString(query.branch)
  const zone = readString(query.zone)
  const area = readString(query.area)
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  const picked = await resolveZoneAreaBranchIds(
    event,
    scope,
    zone ?? undefined,
    area ?? undefined,
  )
  let branchIds: string[] | null = picked ?? null
  if (branch) {
    branchIds = branchIds ? (branchIds.includes(branch) ? [branch] : []) : [branch]
  }
  if (!branch && !zone && !area && !scope.isArea) {
    branchIds = [...scope.branchIds]
  }
  return { branch, zone, area, branchIds }
}

async function loadAvsCore(
  event: H3Event,
  scope: PortalScope,
  branchIds: string[] | null,
) {
  const locationFilter = mergeFilters(
    branchIds ? { branch: { _in: branchIds } } : undefined,
    scopeFilter(scope),
  )
  const [locationsRes, departmentsRes, peopleRes, branchesRes] = await Promise.all([
    listItems<RawLocation>(event, scope, 'outreach_locations', {
      filter: locationFilter,
      fields: [
        'id',
        'branch',
        'zone',
        'name',
        'category',
        'address',
        'ownership',
        'contact_name',
        'contact_phone',
        'visiting_days',
        'notes',
        'status',
        'created_at',
      ],
      sort: 'name',
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'departments', {
      filter: { status: { _eq: 'active' } },
      fields: ['id', 'name', 'code', 'branch', 'zone', 'area'],
      limit: -1,
    }).catch(() => ({ data: [] as Record<string, unknown>[] })),
    listItems<RawPerson>(event, scope, 'people', {
      filter: { status: { _eq: 'active' } },
      fields: [
        'id',
        'first_name',
        'last_name',
        'preferred_name',
        'branch',
        'status',
        'worker_roles',
      ],
      limit: -1,
    }).catch(() => ({ data: [] as RawPerson[] })),
    listItems<{
      id: string
      name: string
      zone: string | null
      area: string | null
    }>(event, scope, 'branches', {
      fields: ['id', 'name', 'zone', 'area'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{
        id: string
        name: string
        zone: string | null
        area: string | null
      }>,
    })),
  ])

  const locations = locationsRes.data ?? []
  const locationById = new Map(locations.map((row) => [String(row.id), row]))
  const locationIds = [...locationById.keys()]
  const linksRes =
    locationIds.length > 0
      ? await listItems<RawLink>(event, scope, 'outreach_location_secretaries', {
          filter: { location: { _in: locationIds } },
          fields: ['id', 'location', 'person', 'created_at'],
          limit: -1,
        }).catch(() => ({ data: [] as RawLink[] }))
      : { data: [] as RawLink[] }
  const links = (linksRes.data ?? []).filter(
    (row) => row.location && row.person && locationById.has(String(row.location)),
  )
  const people = peopleRes.data ?? []
  const personById = new Map(people.map((row) => [String(row.id), row]))
  const nameById = new Map(people.map((row) => [String(row.id), personName(row)]))

  // Ministry-unit memberships (area units + per-branch children) are a second
  // source of Minister/Teacher/AVS membership beside people.worker_roles.
  const unitDept = new Map<
    string,
    { category: AvsCategoryKey; branch: string | null; areaWide: boolean }
  >()
  for (const dept of departmentsRes.data ?? []) {
    const code = String(dept.code ?? '').toUpperCase()
    const category: AvsCategoryKey | null = code.startsWith('MINISTERS')
      ? 'minister'
      : code.startsWith('TEACHERS')
        ? 'teacher'
        : code.startsWith('AVS')
          ? 'avs'
          : null
    if (!category) continue
    const branch = dept.branch ? String(dept.branch) : null
    unitDept.set(String(dept.id), {
      category,
      branch,
      areaWide: !dept.branch && !dept.zone,
    })
  }
  const branchMembers = new Map<string, Record<AvsCategoryKey, Set<string>>>()
  const areaMembers = emptyCategorySet()
  if (unitDept.size > 0) {
    const membershipRes = await listItems<{
      people: string | null
      departments: string | null
    }>(event, scope, 'people_departments', {
      filter: {
        _and: [
          { status: { _eq: 'active' } },
          { departments: { _in: [...unitDept.keys()] } },
        ],
      },
      fields: ['people', 'departments'],
      limit: -1,
    }).catch(() => ({
      data: [] as Array<{ people: string | null; departments: string | null }>,
    }))
    for (const row of membershipRes.data ?? []) {
      if (!row.people || !row.departments) continue
      const info = unitDept.get(String(row.departments))
      if (!info) continue
      if (info.branch) {
        let sets = branchMembers.get(info.branch)
        if (!sets) {
          sets = emptyCategorySet()
          branchMembers.set(info.branch, sets)
        }
        sets[info.category].add(String(row.people))
      } else if (info.areaWide) {
        areaMembers[info.category].add(String(row.people))
      }
    }
  }

  const hasCategory = (
    personId: string,
    category: AvsCategoryKey,
    branchId: string | null,
  ): boolean => {
    const person = personById.get(personId)
    if (person && personHasWorkerRole(person, category)) return true
    if (areaMembers[category].has(personId)) return true
    if (branchId) {
      const sets = branchMembers.get(branchId)
      if (sets?.[category].has(personId)) return true
    } else {
      for (const sets of branchMembers.values()) {
        if (sets[category].has(personId)) return true
      }
    }
    return false
  }

  const branches = branchesRes.data ?? []
  const branchName = new Map(branches.map((row) => [String(row.id), row.name]))
  const extraNames = await branchNames(event, scope).catch(
    () => new Map<string, string>(),
  )
  for (const [id, name] of extraNames) {
    if (!branchName.has(id)) branchName.set(id, name)
  }

  return {
    locations,
    locationById,
    links,
    people,
    personById,
    nameById,
    branches,
    branchName,
    hasCategory,
  }
}

/** Per-branch comparison: secretaries who are Ministers / Teachers / AVS vs
 *  the actual number of those members in the branch. */
export async function buildAvsDashboard(
  event: H3Event,
  scopeInput?: PortalScope,
  rawQuery: Record<string, unknown> = {},
) {
  const scope = scopeInput ?? (await getPortalScope(event))
  requireCan(scope, 'outreach_locations', 'read')
  const { branchIds } = await resolveAvsBranchIds(event, scope, rawQuery)
  const core = await loadAvsCore(event, scope, branchIds)
  const activeLocationIds = new Set(
    core.locations
      .filter((row) => (row.status ?? 'active') === 'active')
      .map((row) => String(row.id)),
  )
  const branches = core.branches
    .filter((row) => (branchIds ? branchIds.includes(String(row.id)) : true))
    .sort((a, b) => a.name.localeCompare(b.name))

  // Resolve each secretary to one branch: their home branch, else the branch
  // of the location they visit.
  const secretaryBranch = new Map<string, string>()
  for (const link of core.links) {
    if (!link.person || !link.location) continue
    const location = core.locationById.get(String(link.location))
    if (!location || !activeLocationIds.has(String(location.id))) continue
    const person = core.personById.get(String(link.person))
    const branch = person?.branch || location.branch
    if (!branch) continue
    if (!secretaryBranch.has(String(link.person))) {
      secretaryBranch.set(String(link.person), String(branch))
    }
  }

  const rows = branches.map((branch) => {
    const branchId = String(branch.id)
    const activePeople = core.people.filter(
      (person) => String(person.branch ?? '') === branchId,
    )
    const secretaries = [...secretaryBranch.entries()]
      .filter(([, branchValue]) => branchValue === branchId)
      .map(([personId]) => personId)
    const countActual = (category: AvsCategoryKey) =>
      activePeople.filter((person) =>
        core.hasCategory(String(person.id), category, branchId),
      ).length
    const countSecretaries = (category: AvsCategoryKey) =>
      secretaries.filter((personId) => core.hasCategory(personId, category, branchId))
        .length
    return {
      branch: branchId,
      branch_name: branch.name,
      zone: branch.zone,
      actual_ministers: countActual('minister'),
      secretary_ministers: countSecretaries('minister'),
      actual_teachers: countActual('teacher'),
      secretary_teachers: countSecretaries('teacher'),
      actual_avs: countActual('avs'),
      secretary_avs: countSecretaries('avs'),
      secretaries_total: secretaries.length,
    }
  })

  const totals = rows.reduce(
    (acc, row) => ({
      actual_ministers: acc.actual_ministers + row.actual_ministers,
      secretary_ministers: acc.secretary_ministers + row.secretary_ministers,
      actual_teachers: acc.actual_teachers + row.actual_teachers,
      secretary_teachers: acc.secretary_teachers + row.secretary_teachers,
      actual_avs: acc.actual_avs + row.actual_avs,
      secretary_avs: acc.secretary_avs + row.secretary_avs,
      secretaries_total: acc.secretaries_total + row.secretaries_total,
    }),
    {
      actual_ministers: 0,
      secretary_ministers: 0,
      actual_teachers: 0,
      secretary_teachers: 0,
      actual_avs: 0,
      secretary_avs: 0,
      secretaries_total: 0,
    },
  )

  return {
    filters: { branch: branchIds && branchIds.length === 1 ? branchIds[0] : null },
    branches: rows,
    totals,
    active_locations: activeLocationIds.size,
    total_locations: core.locations.length,
  }
}

function categoryLabel(category: string): string {
  return OUTREACH_LOCATION_CATEGORY_LABELS[category] ?? category.replace(/_/g, ' ')
}

/** AVS quarterly report: computed metrics + saved challenges/testimony. */
export async function buildAvsQuarterlyReport(
  event: H3Event,
  rawQuery: Record<string, unknown> = {},
  scopeInput?: PortalScope,
) {
  const scope = scopeInput ?? (await getPortalScope(event))
  requireCan(scope, 'outreach_locations', 'read')
  const quarter = quarterFromQuery(rawQuery.quarter)
  const { branch, zone, area, branchIds } = await resolveAvsBranchIds(
    event,
    scope,
    rawQuery,
  )
  const core = await loadAvsCore(event, scope, branchIds)
  const scopeBranchIds = branchIds
  const inScopeBranch = (branchId: string | null): boolean =>
    !scopeBranchIds || (!!branchId && scopeBranchIds.includes(branchId))

  const peopleInScope = core.people.filter((person) =>
    inScopeBranch(person.branch ? String(person.branch) : null),
  )
  const ministerCount = peopleInScope.filter((person) =>
    core.hasCategory(
      String(person.id),
      'minister',
      person.branch ? String(person.branch) : null,
    ),
  ).length
  const teacherCount = peopleInScope.filter((person) =>
    core.hasCategory(
      String(person.id),
      'teacher',
      person.branch ? String(person.branch) : null,
    ),
  ).length

  const newSchools = core.locations
    .filter((location) => {
      const created = location.created_at
        ? new Date(location.created_at).toISOString()
        : ''
      return created >= quarter.startIso && created < quarter.endIso
    })
    .map((location) => ({
      id: String(location.id),
      name: location.name,
      category: location.category,
      category_label: categoryLabel(location.category),
      branch_name: location.branch
        ? (core.branchName.get(String(location.branch)) ?? null)
        : null,
      created_at: location.created_at,
    }))

  const activeLocationIds = new Set(
    core.locations
      .filter((location) => (location.status ?? 'active') === 'active')
      .map((location) => String(location.id)),
  )
  const assignmentsByLocation = new Map<string, Set<string>>()
  const activeSecretaries = new Set<string>()
  const newSecretaries = new Set<string>()
  for (const link of core.links) {
    if (!link.person || !link.location) continue
    const locationId = String(link.location)
    const personId = String(link.person)
    const set = assignmentsByLocation.get(locationId) ?? new Set<string>()
    set.add(personId)
    assignmentsByLocation.set(locationId, set)
    if (activeLocationIds.has(locationId)) activeSecretaries.add(personId)
    const created = link.created_at ? new Date(link.created_at).toISOString() : ''
    if (created >= quarter.startIso && created < quarter.endIso) {
      newSecretaries.add(personId)
    }
  }

  const avsSecretaries = [...activeSecretaries].filter((personId) => {
    const person = core.personById.get(personId)
    return core.hasCategory(
      personId,
      'avs',
      person?.branch ? String(person.branch) : null,
    )
  })

  const schoolsWithSecretaries = core.locations
    .map((location) => {
      const people = [
        ...(assignmentsByLocation.get(String(location.id)) ?? new Set<string>()),
      ]
      return {
        id: String(location.id),
        name: location.name,
        category: location.category,
        category_label: categoryLabel(location.category),
        ownership: location.ownership,
        status: location.status ?? 'active',
        branch_name: location.branch
          ? (core.branchName.get(String(location.branch)) ?? null)
          : null,
        contact_name: location.contact_name,
        contact_phone: location.contact_phone,
        visiting_days: location.visiting_days,
        secretary_count: people.length,
        secretary_names: people
          .map((personId) => core.nameById.get(personId) ?? 'Unnamed secretary')
          .sort((a, b) => a.localeCompare(b)),
      }
    })
    .filter((row) => row.secretary_count > 0)

  // Narrative fields for the selected scope (branch, zone or area).
  const zoneFilter = typeof rawQuery.zone === 'string' ? rawQuery.zone : null
  const scopeKey = branch
    ? `branch:${branch}`
    : zoneFilter
      ? `zone:${zoneFilter}`
      : `area:${area ?? scope.areaId ?? 'all'}`
  let saved: Record<string, unknown> | null
  try {
    const savedRows = await listItems<Record<string, unknown>>(
      event,
      scope,
      'avs_quarterly_reports',
      {
        filter: {
          _and: [{ scope_key: { _eq: scopeKey } }, { period: { _eq: quarter.period } }],
        },
        fields: [
          'id',
          'period',
          'scope_key',
          'challenges',
          'victory_testimony',
          'updated_by',
          'updated_at',
        ],
        limit: 1,
      },
    )
    saved = savedRows.data[0] ?? null
  } catch {
    saved = null
  }
  // Pull branch narratives for the same quarter so a zone/area report gathers
  // every branch's challenges and testimonies together.
  let branchNarratives: Array<{
    branch: string
    branch_name: string | null
    challenges: string
    victory_testimony: string
  }> = []
  if (!branch && branchIds && branchIds.length > 0) {
    try {
      const branchRows = await listItems<Record<string, unknown>>(
        event,
        scope,
        'avs_quarterly_reports',
        {
          filter: {
            _and: [
              { period: { _eq: quarter.period } },
              { branch: { _in: branchIds } },
              { scope_key: { _starts_with: 'branch:' } },
            ],
          },
          fields: ['branch', 'challenges', 'victory_testimony'],
          limit: -1,
        },
      )
      branchNarratives = branchRows.data
        .filter(
          (row) =>
            String(row.challenges ?? '').trim() !== '' ||
            String(row.victory_testimony ?? '').trim() !== '',
        )
        .map((row) => ({
          branch: String(row.branch),
          branch_name: core.branchName.get(String(row.branch)) ?? null,
          challenges: String(row.challenges ?? ''),
          victory_testimony: String(row.victory_testimony ?? ''),
        }))
        .sort((a, b) =>
          String(a.branch_name ?? '').localeCompare(String(b.branch_name ?? '')),
        )
    } catch {
      branchNarratives = []
    }
  }

  return {
    period: quarter.period,
    period_label: quarter.label,
    scope_key: scopeKey,
    filters: { branch, zone, area },
    metrics: {
      new_schools_centres: newSchools.length,
      minister_count: ministerCount,
      new_secretaries: newSecretaries.size,
      sunday_school_teachers: teacherCount,
      secretaries_avs_members: avsSecretaries.length,
      active_secretaries: activeSecretaries.size,
      schools_with_secretaries: schoolsWithSecretaries.length,
    },
    new_schools: newSchools,
    new_secretary_names: [...newSecretaries]
      .map((id) => core.nameById.get(id) ?? 'Unnamed secretary')
      .sort((a, b) => a.localeCompare(b)),
    avs_secretary_names: avsSecretaries
      .map((id) => core.nameById.get(id) ?? 'Unnamed secretary')
      .sort((a, b) => a.localeCompare(b)),
    schools_with_secretaries: schoolsWithSecretaries,
    challenges: (saved?.challenges as string | null) ?? '',
    victory_testimony: (saved?.victory_testimony as string | null) ?? '',
    branch_narratives: branchNarratives,
    saved_at: (saved?.updated_at as string | null) ?? null,
    visiting_days: [...OUTREACH_VISITING_DAYS],
  }
}

/** Save the narrative fields for a quarter/scope (upsert). */
export async function saveAvsQuarterlyNarrative(
  event: H3Event,
  scope: PortalScope,
  body: Record<string, unknown>,
) {
  requireCan(scope, 'outreach_locations', 'update')
  const quarter = quarterFromQuery(body.quarter)
  const branch = readString(body.branch)
  const zone = readString(body.zone)
  const areaRaw = readString(body.area)
  const area = areaRaw ?? scope.areaId
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  if (zone && !scope.isArea) {
    const visibleZones = await scopeZoneIds(event, scope)
    if (!visibleZones.includes(zone)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That zone is outside your scope',
        data: { code: 'zone_out_of_scope' },
      })
    }
  }
  if (area && !scope.isArea && area !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  const scopeKey = branch
    ? `branch:${branch}`
    : zone
      ? `zone:${zone}`
      : `area:${area ?? 'all'}`
  const challenges = readString(body.challenges)
  const victory = readString(body.victory_testimony)
  const now = new Date().toISOString()
  try {
    const existing = await listItems<{ id: string }>(
      event,
      scope,
      'avs_quarterly_reports',
      {
        filter: {
          _and: [{ scope_key: { _eq: scopeKey } }, { period: { _eq: quarter.period } }],
        },
        fields: ['id'],
        limit: 1,
      },
    )
    const payload = {
      period: quarter.period,
      branch,
      area,
      scope_key: scopeKey,
      challenges,
      victory_testimony: victory,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    if (existing.data[0]) {
      const { updateItem } = await import('./portal')
      await updateItem(
        event,
        scope,
        'avs_quarterly_reports',
        String(existing.data[0].id),
        payload,
      )
    } else {
      const { createItem } = await import('./portal')
      await createItem(event, scope, 'avs_quarterly_reports', payload)
    }
    return {
      period: quarter.period,
      scope_key: scopeKey,
      challenges,
      victory_testimony: victory,
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'avs_report_store', '0271')
  }
}
