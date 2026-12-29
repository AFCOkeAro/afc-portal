import type { H3Event } from 'h3'
import { syncDepartmentLeader } from './department-leader'
import { createItem, listItems, updateItem, type PortalScope } from './portal'

/**
 * Ensure one person has an active junction row in a department, optionally
 * reactivating an existing inactive row and creating the leader pointer.
 * Shared by the main member-link route and the area -> lower-level branch
 * placement (batch 75).
 */
export async function ensureDepartmentMember(
  event: H3Event,
  scope: PortalScope,
  input: {
    departmentId: string
    personId: string
    role: string | null
    branch: string | null
    zone: string | null
  },
): Promise<{ id: string; reactivated: boolean }> {
  const existing = await listItems<Record<string, unknown>>(
    event,
    scope,
    'people_departments',
    {
      filter: {
        _and: [
          { departments: { _eq: input.departmentId } },
          { people: { _eq: input.personId } },
        ],
      },
      fields: ['id', 'status', 'role'],
      limit: 1,
    },
  )
  const row = existing.data[0]
  if (row && row.status === 'active') {
    if (String(row.role ?? '') !== String(input.role ?? '')) {
      await updateItem(event, scope, 'people_departments', String(row.id), {
        role: input.role,
        branch: input.branch,
        zone: input.zone,
      })
    }
    if (input.role === 'leader') {
      await syncDepartmentLeader(event, scope, input.departmentId, input.personId, {
        branch: input.branch,
        zone: input.zone,
      })
    } else {
      const dept = await listItems<Record<string, unknown>>(event, scope, 'departments', {
        filter: { id: { _eq: input.departmentId } },
        fields: ['id', 'leader_person'],
        limit: 1,
      }).catch(() => ({ data: [] as Record<string, unknown>[] }))
      if (String(dept.data[0]?.leader_person ?? '') === input.personId) {
        await syncDepartmentLeader(event, scope, input.departmentId, null, {
          branch: input.branch,
          zone: input.zone,
        })
      }
    }
    return { id: String(row.id), reactivated: false }
  }
  if (row) {
    await updateItem(event, scope, 'people_departments', String(row.id), {
      status: 'active',
      role: input.role,
      branch: input.branch,
      zone: input.zone,
    })
    if (input.role === 'leader') {
      await syncDepartmentLeader(event, scope, input.departmentId, input.personId, {
        branch: input.branch,
        zone: input.zone,
      })
    }
    return { id: String(row.id), reactivated: true }
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'people_departments',
    {
      departments: input.departmentId,
      people: input.personId,
      role: input.role,
      joined_at: new Date().toISOString().slice(0, 10),
      status: 'active',
      branch: input.branch,
      zone: input.zone,
    },
  )
  if (input.role === 'leader') {
    await syncDepartmentLeader(event, scope, input.departmentId, input.personId, {
      branch: input.branch,
      zone: input.zone,
    })
  }
  return { id: String(created.id), reactivated: false }
}
