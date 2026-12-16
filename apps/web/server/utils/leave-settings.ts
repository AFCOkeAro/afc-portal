import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import type { PortalScope } from './portal'

function isRateLimit(error: unknown): boolean {
  const status =
    (error as { statusCode?: number; status?: number })?.statusCode ??
    (error as { status?: number })?.status
  return (
    status === 429 ||
    /too many requests|429/i.test(
      String((error as { message?: string })?.message ?? error),
    )
  )
}

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/** Retry Directus rate-limited sync writes/reads (429) with short backoff. */
async function leaveFetch<T>(
  event: H3Event,
  path: string,
  options: Parameters<typeof directusFetch>[2],
): Promise<T> {
  let attempt = 0
  for (;;) {
    try {
      return await directusFetch<T>(event, path, options)
    } catch (error) {
      if (attempt < 4 && isRateLimit(error)) {
        attempt += 1
        await wait(150 * attempt)
        continue
      }
      throw error
    }
  }
}

export interface LeaveGroupRule {
  id: string
  department: string
  allowance_days: number
}

export interface LeavePolicy {
  default_days: number
  rules: LeaveGroupRule[]
}

export async function leaveServerToken(event: H3Event): Promise<string> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken) return serverToken
  return directusAdminToken(event)
}

export async function readLeavePolicy(event: H3Event): Promise<LeavePolicy> {
  const token = await leaveServerToken(event)
  const settings = await leaveFetch<{ data: Array<{ default_days?: number }> }>(
    event,
    '/items/leave_settings',
    {
      accessToken: token,
      query: {
        filter: { id: { _eq: 'default' } },
        fields: 'default_days',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  const rules = await leaveFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/leave_group_rules',
    {
      accessToken: token,
      query: {
        fields: 'id,department,allowance_days',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  return {
    default_days: Number(settings.data?.[0]?.default_days ?? 21),
    rules: (rules.data ?? []).map((row) => ({
      id: String(row.id),
      department: String(row.department),
      allowance_days: Number(row.allowance_days ?? 0),
    })),
  }
}

export async function upsertLeaveSettings(
  event: H3Event,
  defaultDays: number,
  userId: string | null,
): Promise<void> {
  const token = await leaveServerToken(event)
  const existing = await leaveFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/leave_settings',
    {
      accessToken: token,
      query: { filter: { id: { _eq: 'default' } }, fields: 'id', limit: 1 },
    },
  ).catch(() => ({ data: [] }))
  const now = new Date().toISOString()
  if (existing.data?.[0]) {
    await directusFetch(event, '/items/leave_settings/default', {
      method: 'PATCH',
      accessToken: token,
      body: { default_days: defaultDays, updated_by: userId, updated_at: now },
    })
  } else {
    await directusFetch(event, '/items/leave_settings', {
      method: 'POST',
      accessToken: token,
      body: {
        id: 'default',
        default_days: defaultDays,
        updated_by: userId,
        updated_at: now,
      },
    })
  }
}

export async function upsertLeaveGroupRule(
  event: H3Event,
  input: { department: string; allowanceDays: number; userId: string | null },
): Promise<LeaveGroupRule> {
  const token = await leaveServerToken(event)
  const existing = await leaveFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/leave_group_rules',
    {
      accessToken: token,
      query: {
        filter: { department: { _eq: input.department } },
        fields: 'id',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  const now = new Date().toISOString()
  if (existing.data?.[0]) {
    const res = await leaveFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/leave_group_rules/${existing.data[0].id}`,
      {
        method: 'PATCH',
        accessToken: token,
        body: { allowance_days: input.allowanceDays, updated_at: now },
      },
    )
    return {
      id: String(res.data.id),
      department: String(res.data.department),
      allowance_days: Number(res.data.allowance_days),
    }
  }
  const res = await leaveFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/leave_group_rules',
    {
      method: 'POST',
      accessToken: token,
      body: {
        department: input.department,
        allowance_days: input.allowanceDays,
        created_by: input.userId,
        created_at: now,
        updated_at: now,
      },
    },
  )
  return {
    id: String(res.data.id),
    department: String(res.data.department),
    allowance_days: Number(res.data.allowance_days),
  }
}

export async function deleteLeaveGroupRule(
  event: H3Event,
  id: string,
): Promise<{ department: string | null }> {
  const token = await leaveServerToken(event)
  const existing = await leaveFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/leave_group_rules/${id}`,
    { accessToken: token, query: { fields: 'id,department' } },
  ).catch(() => null)
  if (!existing?.data) return { department: null }
  await directusFetch(event, `/items/leave_group_rules/${id}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return {
    department: existing.data.department ? String(existing.data.department) : null,
  }
}

/**
 * Auto-create/update leave_balances for active people in scope for a year.
 * When `department` is given only active members of that department are
 * synced; otherwise the global duration applies to all active people with
 * department rules overriding it.
 */
export async function syncLeaveBalances(
  event: H3Event,
  scope: PortalScope,
  year: number,
  options: { department?: string | null; userId?: string | null } = {},
): Promise<{ created: number; updated: number; people: number; errors: number }> {
  const token = await leaveServerToken(event)
  const policy = await readLeavePolicy(event)
  const ruleByDepartment = new Map(
    policy.rules.map((rule) => [rule.department, rule.allowance_days]),
  )

  let departmentMembers: Set<string> | null = null
  if (options.department) {
    const memberships = await leaveFetch<{ data: Array<{ people?: string | null }> }>(
      event,
      '/items/people_departments',
      {
        accessToken: token,
        query: {
          filter: {
            departments: { _eq: options.department },
            status: { _eq: 'active' },
          },
          fields: 'people',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] }))
    departmentMembers = new Set(
      (memberships.data ?? [])
        .map((row) => String(row.people ?? ''))
        .filter((value) => value.length > 0),
    )
  }

  const peopleFilter: Record<string, unknown> = {
    status: { _eq: 'active' },
    ...(scope.isArea ? {} : { branch: { _in: scope.branchIds } }),
  }
  const people = await leaveFetch<{
    data: Array<{ id?: string | null; branch?: string | null }>
  }>(event, '/items/people', {
    accessToken: token,
    query: { filter: peopleFilter, fields: 'id,branch', limit: -1 },
  })
  const targetPeople = (people.data ?? []).filter((row) => {
    if (!row.id) return false
    if (departmentMembers && !departmentMembers.has(String(row.id))) return false
    return true
  })

  const membershipsByPerson = new Map<string, Set<string>>()
  if (!options.department && ruleByDepartment.size > 0) {
    const memberships = await leaveFetch<{
      data: Array<{ people?: string | null; departments?: string | null }>
    }>(event, '/items/people_departments', {
      accessToken: token,
      query: {
        filter: { status: { _eq: 'active' } },
        fields: 'people,departments',
        limit: -1,
      },
    }).catch(() => ({ data: [] }))
    for (const row of memberships.data ?? []) {
      const personId = String(row.people ?? '')
      const deptId = String(row.departments ?? '')
      if (!personId || !deptId) continue
      const set = membershipsByPerson.get(personId) ?? new Set<string>()
      set.add(deptId)
      membershipsByPerson.set(personId, set)
    }
  }

  const branches = await leaveFetch<{
    data: Array<{ id?: string | null; zone?: string | null }>
  }>(event, '/items/branches', {
    accessToken: token,
    query: { fields: 'id,zone', limit: -1 },
  }).catch(() => ({ data: [] }))
  const zoneByBranch = new Map(
    (branches.data ?? []).map((row) => [
      String(row.id ?? ''),
      row.zone ? String(row.zone) : null,
    ]),
  )

  const existing = await leaveFetch<{
    data: Array<{ id?: string | null; person?: string | null; allowance_days?: number }>
  }>(event, '/items/leave_balances', {
    accessToken: token,
    query: {
      filter: { year: { _eq: year } },
      fields: 'id,person,allowance_days',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const existingByPerson = new Map(
    (existing.data ?? [])
      .filter((row) => row.person)
      .map((row) => [String(row.person), row]),
  )

  let created = 0
  let updated = 0
  let errors = 0

  const applyOne = async (person: { id?: string | null; branch?: string | null }) => {
    if (!person.id) return
    const personId = String(person.id)
    let computed: number
    if (options.department) {
      computed = ruleByDepartment.get(options.department) ?? policy.default_days
    } else {
      const depts = membershipsByPerson.get(personId)
      const matching = depts
        ? [...depts]
            .map((dept) => ruleByDepartment.get(dept))
            .filter((value): value is number => value !== undefined)
        : []
      computed = matching.length > 0 ? Math.max(...matching) : policy.default_days
    }
    const current = existingByPerson.get(personId)
    try {
      if (current?.id) {
        if (Number(current.allowance_days ?? 0) === computed) return
        await directusFetch(event, `/items/leave_balances/${current.id}`, {
          method: 'PATCH',
          accessToken: token,
          body: { allowance_days: computed },
        })
        updated += 1
      } else {
        const branch = person.branch ? String(person.branch) : null
        await directusFetch(event, '/items/leave_balances', {
          method: 'POST',
          accessToken: token,
          body: {
            person: personId,
            year,
            allowance_days: computed,
            branch,
            zone: branch ? (zoneByBranch.get(branch) ?? null) : null,
            created_by: options.userId ?? null,
          },
        })
        created += 1
      }
    } catch {
      errors += 1
    }
  }

  for (let i = 0; i < targetPeople.length; i += 4) {
    await Promise.all(targetPeople.slice(i, i + 4).map((person) => applyOne(person)))
  }
  return { created, updated, people: targetPeople.length, errors }
}
