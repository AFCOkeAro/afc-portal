import type { H3Event } from 'h3'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
  type TelegramMiniAccess,
} from '../../../utils/telegram-mini-access'

interface DepartmentRow {
  id: string
  name?: string | null
  code?: string | null
  department_type?: string | null
  branch?: string | null
  zone?: string | null
  area?: string | null
  leader_person?: string | null
  description?: string | null
  status?: string | null
}
interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
}
interface LinkRow {
  departments?: string | null
  people?: string | null
  role?: string | null
  status?: string | null
}
interface DepartmentListItem {
  id: string
  name: string
  code: string | null
  kind: 'department' | 'group'
  department_type: string
  branch_name: string | null
  leader_name: string | null
  description: string | null
  member_count: number
}

const PEOPLE_CHUNK = 100

function personName(row: PersonRow | undefined): string | null {
  if (!row) return null
  const first = row.preferred_name || row.first_name
  const name = [first, row.last_name].filter(Boolean).join(' ').trim()
  return name || null
}

function requirePastorDepartmentAccess(access: TelegramMiniAccess): void {
  if (!access.canViewBranchDepartments) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot view branch departments and groups',
      data: { code: 'forbidden' },
    })
  }
}

function telegramDepartmentFilter(access: TelegramMiniAccess): Record<string, unknown> {
  if (access.allBranches) return {}
  const branchIds = access.branches.map((branch) => branch.id)
  const or: Array<Record<string, unknown>> = [{ branch: { _in: branchIds } }]
  const zoneLevel = access.leaderLevel === 'zone' || access.leaderLevel === 'area'
  if (zoneLevel) {
    const zoneIds = access.scope.zoneIds ?? []
    if (zoneIds.length > 0) {
      or.push({
        _and: [{ branch: { _null: true } }, { zone: { _in: zoneIds } }],
      })
    }
  }
  if (access.leaderLevel === 'area' && access.scope.areaId) {
    or.push({
      _and: [
        { branch: { _null: true } },
        { zone: { _null: true } },
        { area: { _eq: access.scope.areaId } },
      ],
    })
  }
  return { _or: or }
}

async function fetchVisibleDepartments(
  event: H3Event,
  token: string,
  access: TelegramMiniAccess,
): Promise<DepartmentRow[]> {
  const res = await directusFetch<{ data: DepartmentRow[] }>(
    event,
    '/items/departments',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [{ status: { _eq: 'active' } }, telegramDepartmentFilter(access)],
        },
        fields:
          'id,name,code,department_type,branch,zone,area,leader_person,description,status',
        sort: 'name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as DepartmentRow[] }))
  return res.data ?? []
}

async function fetchBranchNames(
  event: H3Event,
  token: string,
  branchIds: string[],
): Promise<Map<string, string | null>> {
  if (branchIds.length === 0) return new Map()
  const res = await directusFetch<{
    data: Array<{ id: string; name?: string | null }>
  }>(event, '/items/branches', {
    accessToken: token,
    query: {
      filter: { id: { _in: branchIds } },
      fields: 'id,name',
      limit: branchIds.length,
    },
  }).catch(() => ({ data: [] as Array<{ id: string; name?: string | null }> }))
  return new Map(
    res.data.map((row) => [String(row.id), row.name ? String(row.name) : null]),
  )
}

async function loadPeopleMap(
  event: H3Event,
  token: string,
  ids: string[],
): Promise<Map<string, PersonRow>> {
  const unique = [...new Set(ids.filter(Boolean))]
  const chunkCount = Math.ceil(unique.length / PEOPLE_CHUNK)
  const chunks = Array.from({ length: chunkCount }, (_, index) =>
    unique.slice(index * PEOPLE_CHUNK, (index + 1) * PEOPLE_CHUNK),
  )
  const batches = await Promise.all(
    chunks.map(async (chunk) => {
      const res = await directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk } },
          fields: 'id,first_name,last_name,preferred_name',
          limit: chunk.length,
        },
      }).catch(() => ({ data: [] as PersonRow[] }))
      return res.data ?? []
    }),
  )
  const map = new Map<string, PersonRow>()
  batches.flat().forEach((row) => map.set(String(row.id), row))
  return map
}

async function fetchDepartmentLinks(
  event: H3Event,
  token: string,
  departmentIds: string[],
): Promise<LinkRow[]> {
  if (departmentIds.length === 0) return []
  const res = await directusFetch<{ data: LinkRow[] }>(
    event,
    '/items/people_departments',
    {
      accessToken: token,
      query: {
        filter: {
          _and: [{ departments: { _in: departmentIds } }, { status: { _eq: 'active' } }],
        },
        fields: 'departments,people,role,status',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as LinkRow[] }))
  return res.data ?? []
}

function countMembers(links: LinkRow[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const link of links) {
    if (!link.departments) continue
    const key = String(link.departments)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function toDepartmentItem(
  row: DepartmentRow,
  branchNames: Map<string, string | null>,
  leaders: Map<string, PersonRow>,
  counts: Map<string, number>,
): DepartmentListItem {
  const id = String(row.id)
  const kind = String(row.department_type ?? '') === 'group' ? 'group' : 'department'
  return {
    id,
    name: String(row.name ?? 'Department'),
    code: row.code ? String(row.code) : null,
    kind,
    department_type: String(row.department_type ?? kind),
    branch_name: row.branch ? (branchNames.get(String(row.branch)) ?? null) : null,
    leader_name: row.leader_person
      ? personName(leaders.get(String(row.leader_person)))
      : null,
    description: row.description ? String(row.description) : null,
    member_count: counts.get(id) ?? 0,
  }
}

function buildDepartmentItems(
  departments: DepartmentRow[],
  branchNames: Map<string, string | null>,
  leaders: Map<string, PersonRow>,
  links: LinkRow[],
): DepartmentListItem[] {
  const counts = countMembers(links)
  return departments.map((row) => toDepartmentItem(row, branchNames, leaders, counts))
}

async function loadDepartmentDetail(
  event: H3Event,
  token: string,
  items: DepartmentListItem[],
  links: LinkRow[],
  detailId: string,
): Promise<{
  department: DepartmentListItem
  members: Array<{ id: string; name: string; role: string; status: string }>
}> {
  const department = items.find((row) => row.id === detailId)
  if (!department) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That department or group was not found in your branch',
      data: { code: 'not_found' },
    })
  }
  const detailLinks = links.filter((link) => String(link.departments ?? '') === detailId)
  const peopleMap = await loadPeopleMap(
    event,
    token,
    detailLinks
      .map((link) => link.people)
      .filter((value): value is string => Boolean(value)),
  )
  const members = detailLinks
    .map((link) => ({
      id: String(link.people ?? ''),
      name: personName(peopleMap.get(String(link.people ?? ''))) ?? 'Member',
      role: link.role ? String(link.role) : 'member',
      status: link.status ? String(link.status) : 'active',
    }))
    .filter((member) => member.id)
    .sort((a, b) => a.name.localeCompare(b.name))
  return { department, members }
}

/** GET /api/telegram/mini/departments — pastor read-only branch departments/groups. */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  requirePastorDepartmentAccess(access)
  const detailId =
    typeof getQuery(event).id === 'string' ? String(getQuery(event).id).trim() : ''
  const token = await directusAdminToken(event)
  const departments = await fetchVisibleDepartments(event, token, access)
  const branchIds = [
    ...new Set(
      departments
        .map((row) => row.branch)
        .filter((value): value is string => Boolean(value)),
    ),
  ]
  const [branchNames, leaders, links] = await Promise.all([
    fetchBranchNames(event, token, branchIds),
    loadPeopleMap(
      event,
      token,
      departments
        .map((row) => row.leader_person)
        .filter((value): value is string => Boolean(value)),
    ),
    fetchDepartmentLinks(
      event,
      token,
      departments.map((row) => String(row.id)),
    ),
  ])
  const items = buildDepartmentItems(departments, branchNames, leaders, links)
  if (!detailId) return { data: { departments: items } }
  return { data: await loadDepartmentDetail(event, token, items, links, detailId) }
})
