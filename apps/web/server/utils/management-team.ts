import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import type { MiniProfileUnit } from './telegram-mini-access'
import {
  MANAGEMENT_TEAM_MODULE_KEYS,
  MANAGEMENT_TEAM_MODULES,
  forgetPositionModuleCache,
} from './position-modules'

export interface ManagementScope {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  branch: string | null
  zone: string | null
  area: string | null
}

export interface ManagementTeamMemberRow {
  id: string
  scope_type: 'branch' | 'zone' | 'area'
  branch: string | null
  zone: string | null
  area: string | null
  person: string
  title: string | null
  modules: string[]
  status: string
  created_at: string | null
}

export interface ManagementTeamMemberView extends ManagementTeamMemberRow {
  person_name: string
  module_labels: string[]
}

interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
  status?: string | null
}

interface BranchRow {
  id: string
  name?: string | null
}

export function managementScopeFromUnit(unit: MiniProfileUnit): ManagementScope {
  return {
    scope_type: unit.kind,
    scope_id: unit.id,
    branch: unit.kind === 'branch' ? unit.id : null,
    zone: unit.kind === 'zone' ? unit.id : null,
    area: unit.kind === 'area' ? unit.id : null,
  }
}

export function managementScopeFilter(scope: ManagementScope): Record<string, unknown> {
  return {
    scope_type: { _eq: scope.scope_type },
    ...(scope.branch ? { branch: { _eq: scope.branch } } : {}),
    ...(scope.zone ? { zone: { _eq: scope.zone } } : {}),
    ...(scope.area ? { area: { _eq: scope.area } } : {}),
  }
}

function displayName(person: PersonRow): string {
  const first = person.preferred_name || person.first_name
  return [first, person.last_name].filter(Boolean).join(' ') || 'Unnamed member'
}

async function fetchScopeBranches(
  event: H3Event,
  token: string,
  filter: Record<string, unknown>,
): Promise<BranchRow[]> {
  const res = await directusFetch<{ data: BranchRow[] }>(event, '/items/branches', {
    accessToken: token,
    query: { filter, fields: 'id,name', sort: 'name', limit: -1 },
  }).catch(() => ({ data: [] as BranchRow[] }))
  return res.data ?? []
}

function branchScopeFilter(scope: ManagementScope): Record<string, unknown> | null {
  if (scope.scope_type === 'branch' && scope.branch) return { id: { _eq: scope.branch } }
  if (scope.scope_type === 'zone' && scope.zone) return { zone: { _eq: scope.zone } }
  if (scope.scope_type === 'area' && scope.area) return { area: { _eq: scope.area } }
  return null
}

async function loadBranchesForScope(
  event: H3Event,
  token: string,
  scope: ManagementScope,
): Promise<Array<{ id: string; name: string }>> {
  const filter = branchScopeFilter(scope)
  if (!filter) return []
  const rows = await fetchScopeBranches(event, token, filter)
  return rows.map((branch) => ({
    id: String(branch.id),
    name: String(branch.name ?? ''),
  }))
}

function allowedModules(modules: unknown): string[] {
  if (!Array.isArray(modules)) return []
  return modules
    .map((moduleKey) => String(moduleKey ?? ''))
    .filter((moduleKey) =>
      (MANAGEMENT_TEAM_MODULE_KEYS as readonly string[]).includes(moduleKey),
    )
}

function moduleLabels(modules: string[]): string[] {
  const labels = new Map(
    MANAGEMENT_TEAM_MODULES.map((module) => [module.key, module.label]),
  )
  return modules.map((moduleKey) => labels.get(moduleKey) ?? moduleKey)
}

async function loadTeamRows(
  event: H3Event,
  token: string,
  scope: ManagementScope,
): Promise<ManagementTeamMemberRow[]> {
  const res = await directusFetch<{ data: ManagementTeamMemberRow[] }>(
    event,
    '/items/management_team_members',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [managementScopeFilter(scope), { status: { _eq: 'active' } }],
        },
        fields: 'id,scope_type,branch,zone,area,person,title,modules,status,created_at',
        sort: 'created_at',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as ManagementTeamMemberRow[] }))
  return res.data ?? []
}

async function loadPeopleByFilter(
  event: H3Event,
  token: string,
  filter: Record<string, unknown>,
  fields = 'id,first_name,last_name,preferred_name,branch,status',
): Promise<PersonRow[]> {
  const res = await directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
    accessToken: token,
    query: {
      filter,
      fields,
      sort: 'last_name,first_name',
      limit: -1,
    },
  }).catch(() => ({ data: [] as PersonRow[] }))
  return res.data ?? []
}

async function loadPeopleByIds(
  event: H3Event,
  token: string,
  ids: string[],
): Promise<PersonRow[]> {
  if (ids.length === 0) return []
  return loadPeopleByFilter(event, token, { id: { _in: ids } })
}

function buildMemberView(
  row: ManagementTeamMemberRow,
  people: Map<string, PersonRow>,
): ManagementTeamMemberView {
  const modules = allowedModules(row.modules)
  const person = people.get(String(row.person))
  return {
    ...row,
    person: String(row.person),
    title: row.title ? String(row.title) : 'Management team',
    modules,
    person_name: person ? displayName(person) : 'Unknown member',
    module_labels: moduleLabels(modules),
  }
}

function buildCandidates(
  rows: PersonRow[],
  branches: Array<{ id: string; name: string }>,
) {
  const branchName = new Map(branches.map((branch) => [branch.id, branch.name]))
  return rows
    .map((row) => {
      const branchId = row.branch ? String(row.branch) : null
      return {
        id: String(row.id),
        name: displayName(row),
        branch: branchId,
        branch_name: branchId ? (branchName.get(branchId) ?? '') : '',
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function loadManagementTeam(
  event: H3Event,
  token: string,
  scope: ManagementScope,
): Promise<{
  members: ManagementTeamMemberView[]
  candidates: Array<{
    id: string
    name: string
    branch: string | null
    branch_name: string
  }>
  branches: Array<{ id: string; name: string }>
}> {
  const branches = await loadBranchesForScope(event, token, scope)
  const branchIds = branches.map((branch) => branch.id)
  const [memberRows, peopleRows] = await Promise.all([
    loadTeamRows(event, token, scope),
    branchIds.length > 0
      ? loadPeopleByFilter(event, token, {
          _and: [{ branch: { _in: branchIds } }, { status: { _eq: 'active' } }],
        })
      : Promise.resolve([] as PersonRow[]),
  ])
  const people = new Map(peopleRows.map((row) => [String(row.id), row] as const))
  const missingIds = memberRows
    .map((row) => String(row.person ?? ''))
    .filter((id) => id && !people.has(id))
  for (const row of await loadPeopleByIds(event, token, [...new Set(missingIds)])) {
    people.set(String(row.id), row)
  }
  const members = memberRows
    .map((row) => buildMemberView(row, people))
    .sort((a, b) => a.person_name.localeCompare(b.person_name))
  return { members, candidates: buildCandidates(peopleRows, branches), branches }
}

export async function isPersonInManagementScope(
  event: H3Event,
  token: string,
  scope: ManagementScope,
  personId: string,
): Promise<{ ok: boolean; person: PersonRow | null }> {
  const res = await directusFetch<{ data: PersonRow | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: token,
      query: {
        fields: 'id,first_name,last_name,preferred_name,branch,status',
      },
    },
  ).catch(() => ({ data: null }))
  const person = res.data
  if (!person) return { ok: false, person: null }
  if (String(person.status ?? 'active') !== 'active') return { ok: false, person }
  if (scope.scope_type === 'branch') {
    return { ok: String(person.branch ?? '') === scope.scope_id, person }
  }
  const branches = await loadBranchesForScope(event, token, scope)
  const ids = new Set(branches.map((branch) => branch.id))
  return { ok: ids.has(String(person.branch ?? '')), person }
}

async function findActiveMember(
  event: H3Event,
  token: string,
  scope: ManagementScope,
  personId: string,
): Promise<ManagementTeamMemberRow | null> {
  const res = await directusFetch<{ data: ManagementTeamMemberRow[] }>(
    event,
    '/items/management_team_members',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [
            managementScopeFilter(scope),
            { person: { _eq: personId } },
            { status: { _eq: 'active' } },
          ],
        },
        fields: 'id,scope_type,branch,zone,area,person,title,modules,status,created_at',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as ManagementTeamMemberRow[] }))
  return res.data?.[0] ?? null
}

async function writeMember(
  event: H3Event,
  token: string,
  scope: ManagementScope,
  input: {
    person: string
    title: string
    modules: string[]
    createdBy: string | null
    existing: ManagementTeamMemberRow | null
    now: string
  },
): Promise<ManagementTeamMemberRow> {
  if (input.existing) {
    const res = await directusFetch<{ data: ManagementTeamMemberRow }>(
      event,
      `/items/management_team_members/${input.existing.id}`,
      {
        method: 'PATCH',
        accessToken: token,
        body: {
          title: input.title,
          modules: input.modules,
          updated_at: input.now,
        },
      },
    )
    return res.data
  }
  const res = await directusFetch<{ data: ManagementTeamMemberRow }>(
    event,
    '/items/management_team_members',
    {
      method: 'POST',
      accessToken: token,
      body: {
        ...scope,
        person: input.person,
        title: input.title,
        modules: input.modules,
        status: 'active',
        created_by: input.createdBy,
        created_at: input.now,
        updated_at: input.now,
      },
    },
  )
  return res.data
}

export async function saveManagementTeamMember(
  event: H3Event,
  token: string,
  scope: ManagementScope,
  input: {
    person: string
    title: string
    modules: string[]
    created_by: string | null
  },
): Promise<ManagementTeamMemberView> {
  const modules = allowedModules(input.modules)
  const now = new Date().toISOString()
  const existing = await findActiveMember(event, token, scope, input.person)
  const saved = await writeMember(event, token, scope, {
    person: input.person,
    title: input.title || 'Management team',
    modules,
    createdBy: input.created_by,
    existing,
    now,
  })
  forgetPositionModuleCache()
  return {
    ...saved,
    person: String(saved.person),
    title: saved.title ? String(saved.title) : 'Management team',
    modules,
    person_name: '',
    module_labels: moduleLabels(modules),
  }
}

function scopeMatchesRow(scope: ManagementScope, row: ManagementTeamMemberRow): boolean {
  if (String(row.scope_type ?? '') !== scope.scope_type) return false
  const value =
    scope.scope_type === 'branch'
      ? row.branch
      : scope.scope_type === 'zone'
        ? row.zone
        : row.area
  return String(value ?? '') === scope.scope_id
}

export async function deactivateManagementTeamMember(
  event: H3Event,
  token: string,
  scope: ManagementScope,
  id: string,
): Promise<boolean> {
  const res = await directusFetch<{ data: ManagementTeamMemberRow | null }>(
    event,
    `/items/management_team_members/${id}`,
    {
      accessToken: token,
      query: { fields: 'id,scope_type,branch,zone,area,person,status' },
    },
  ).catch(() => ({ data: null }))
  if (!res.data || !scopeMatchesRow(scope, res.data)) return false
  await directusFetch(event, `/items/management_team_members/${id}`, {
    method: 'PATCH',
    accessToken: token,
    body: { status: 'inactive', updated_at: new Date().toISOString() },
  })
  forgetPositionModuleCache()
  return true
}
