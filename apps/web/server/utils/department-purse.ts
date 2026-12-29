import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { positionalDepartmentAllows, type PortalScope } from './portal'
import {
  loadPersonLoginMap,
  loadPurseActor,
  loadPursePersonNames,
  type PurseActor,
  type PurseApproverOption,
} from './youth-purse'

export const DEPARTMENT_APPROVER_ROLES = ['leader', 'assistant', 'treasurer'] as const
export const DEPARTMENT_DISBURSE_ROLES = [
  'leader',
  'assistant',
  'treasurer',
  'secretary',
] as const

export const DEPARTMENT_APPROVER_ROLE_LABELS: Record<string, string> = {
  leader: 'Leader',
  assistant: 'Assistant Leader',
  treasurer: 'Treasurer',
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
  funds_enabled: boolean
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
    funds_enabled: row.funds_enabled !== false,
  }
}

export function departmentInScope(
  scope: PortalScope,
  department: Pick<DepartmentRowLite, 'id' | 'branch' | 'zone' | 'area'>,
): boolean {
  // Member accounts with positional access only see the exact departments or
  // groups assigned to them (and only while the role has a configured module).
  if (scope.positionalOnly) return positionalDepartmentAllows(scope, department.id)
  // Area-wide groups/departments (no branch and no zone) stay visible to every
  // scoped staff member so Group 4 / HQ groups never disappear.
  if (!department.branch && !department.zone) return true
  if (scope.isArea) {
    return !scope.areaId || !department.area || department.area === scope.areaId
  }
  if (department.branch && scope.branchIds.includes(department.branch)) return true
  if (department.zone && scope.zoneIds.includes(department.zone)) return true
  if (department.area && scope.areaId === department.area) return true
  return false
}

export async function loadVisibleDepartments(
  event: H3Event,
  scope: PortalScope,
  token: string,
  options: { moduleKey?: string } = {},
): Promise<DepartmentRowLite[]> {
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/departments',
    {
      accessToken: token,
      query: {
        fields:
          'id,name,code,department_type,branch,zone,area,leader_person,status,funds_enabled',
        sort: 'department_type,name',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  return (res.data ?? [])
    .map(mapDepartmentRow)
    .filter((department) => departmentInScope(scope, department))
    .filter(
      (department) =>
        !options.moduleKey ||
        !scope.positionalOnly ||
        positionalDepartmentAllows(scope, department.id, options.moduleKey),
    )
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
        fields:
          'id,name,code,department_type,branch,zone,area,leader_person,status,funds_enabled',
      },
    },
  ).catch(() => ({ data: null }))
  if (!res.data) return null
  const department = mapDepartmentRow(res.data)
  return departmentInScope(scope, department) ? department : null
}

export function ensureDepartmentFundsEnabled(department: DepartmentRowLite): void {
  if (!department.funds_enabled) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Funds are turned off for this group/department',
      data: { code: 'funds_disabled' },
    })
  }
}

export function departmentApproverRoleLabel(roles: string[]): string {
  const labels = roles
    .map((role) => DEPARTMENT_APPROVER_ROLE_LABELS[role] ?? role)
    .filter(Boolean)
  return labels.join(' / ')
}

/** Eligible outflow approvers: leader, assistant or treasurer of the department/group. */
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
        role: { _in: [...DEPARTMENT_APPROVER_ROLES] },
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
        'Choose an active Group/Department Leader, Assistant or Treasurer for this purse',
      data: {
        code: 'validation_error',
        fields: {
          approver_person: 'Choose this group/department leader, assistant or treasurer',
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

/** Active people_departments people holding any of the requested roles. */
export async function loadDepartmentRoleIds(
  event: H3Event,
  token: string,
  departmentId: string,
  roles: readonly string[],
): Promise<Set<string>> {
  const res = await directusFetch<{
    data: Array<{ people?: string | null }>
  }>(event, '/items/people_departments', {
    accessToken: token,
    query: {
      filter: {
        departments: { _eq: departmentId },
        status: { _eq: 'active' },
        role: { _in: [...roles] },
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
