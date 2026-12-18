import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { departmentScopeFilter, type PortalScope } from './portal'
import {
  loadPersonLoginMap,
  loadPurseActor,
  loadPursePersonNames,
  type PurseActor,
  type PurseApproverOption,
} from './youth-purse'

export const DEPARTMENT_APPROVER_ROLE_LABELS: Record<string, string> = {
  leader: 'Leader',
  assistant: 'Assistant Leader',
  secretary: 'Secretary',
}

export interface DepartmentRowLite {
  id: string
  name: string
  department_type: string
  branch: string | null
  zone: string | null
  area: string | null
  leader_person: string | null
  status: string | null
}

export function mapDepartmentRow(row: Record<string, unknown>): DepartmentRowLite {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    department_type: String(row.department_type ?? 'other'),
    branch: row.branch ? String(row.branch) : null,
    zone: row.zone ? String(row.zone) : null,
    area: row.area ? String(row.area) : null,
    leader_person: row.leader_person ? String(row.leader_person) : null,
    status: row.status ? String(row.status) : null,
  }
}

export function departmentInScope(
  scope: PortalScope,
  department: Pick<DepartmentRowLite, 'branch' | 'zone' | 'area'>,
): boolean {
  if (scope.isArea) {
    return !scope.areaId || !department.area || department.area === scope.areaId
  }
  if (department.branch && scope.branchIds.includes(department.branch)) return true
  if (department.zone && scope.zoneIds.includes(department.zone)) return true
  if (department.area && scope.areaId === department.area) return true
  return !department.branch && !department.zone && !department.area
}

export async function loadVisibleDepartments(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<DepartmentRowLite[]> {
  const filter = departmentScopeFilter(scope)
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/departments',
    {
      accessToken: token,
      query: {
        ...(Object.keys(filter).length > 0 ? { filter } : {}),
        fields: 'id,name,code,department_type,branch,zone,area,leader_person,status',
        sort: 'department_type,name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  return (res.data ?? []).map(mapDepartmentRow)
}

export async function getVisibleDepartment(
  event: H3Event,
  scope: PortalScope,
  token: string,
  departmentId: string,
): Promise<DepartmentRowLite | null> {
  if (!departmentId) return null
  const res = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/departments/${departmentId}`,
    {
      accessToken: token,
      query: {
        fields: 'id,name,code,department_type,branch,zone,area,leader_person,status',
      },
    },
  ).catch(() => ({ data: null }))
  if (!res.data) return null
  const department = mapDepartmentRow(res.data)
  return departmentInScope(scope, department) ? department : null
}

export function departmentApproverRoleLabel(roles: string[]): string {
  const labels = roles
    .map((role) => DEPARTMENT_APPROVER_ROLE_LABELS[role] ?? role)
    .filter(Boolean)
  return labels.join(' / ')
}

/** Eligible outflow approvers: the department/group leader, or active assistants. */
export async function loadDepartmentApprovers(
  event: H3Event,
  token: string,
  department: DepartmentRowLite,
): Promise<PurseApproverOption[]> {
  const rolesByPerson = new Map<string, Set<string>>()
  if (department.leader_person) {
    rolesByPerson.set(department.leader_person, new Set(['leader']))
  }
  const links = await directusFetch<{
    data: Array<{ people?: string | null; role?: string | null }>
  }>(event, '/items/people_departments', {
    accessToken: token,
    query: {
      filter: {
        departments: { _eq: department.id },
        status: { _eq: 'active' },
        role: { _in: ['leader', 'assistant'] },
      },
      fields: 'people,role',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  for (const link of links.data ?? []) {
    if (!link.people) continue
    const person = String(link.people)
    const role = String(link.role ?? '')
    if (!role) continue
    const roles = rolesByPerson.get(person) ?? new Set<string>()
    roles.add(role)
    rolesByPerson.set(person, roles)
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
        role_label: departmentApproverRoleLabel(roles),
        has_login: logins.has(person),
        email: logins.get(person) || null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function resolveDepartmentApprover(
  event: H3Event,
  token: string,
  department: DepartmentRowLite,
  approverPersonId: string,
): Promise<PurseApproverOption> {
  const approvers = await loadDepartmentApprovers(event, token, department)
  const found = approvers.find((approver) => approver.person === approverPersonId)
  if (!found) {
    throw createError({
      statusCode: 422,
      statusMessage:
        'Choose an active Group or Department Leader or Assistant for this purse',
      data: {
        code: 'validation_error',
        fields: {
          approver_person: 'Choose this group/department leader or an active assistant',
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

/** Active people_departments secretaries for this department/group. */
export async function loadDepartmentSecretaryIds(
  event: H3Event,
  token: string,
  departmentId: string,
): Promise<Set<string>> {
  const res = await directusFetch<{
    data: Array<{ people?: string | null }>
  }>(event, '/items/people_departments', {
    accessToken: token,
    query: {
      filter: {
        departments: { _eq: departmentId },
        status: { _eq: 'active' },
        role: { _eq: 'secretary' },
      },
      fields: 'people',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  return new Set(
    (res.data ?? []).map((row) => (row.people ? String(row.people) : '')).filter(Boolean),
  )
}

export async function loadDepartmentPurseActor(
  event: H3Event,
  scope: PortalScope,
  token: string,
): Promise<PurseActor> {
  return loadPurseActor(event, scope, token)
}

export function departmentActorCanDisburse(
  actor: PurseActor,
  secretaryIds: Set<string>,
): boolean {
  return actor.isAdmin || Boolean(actor.personId && secretaryIds.has(actor.personId))
}
