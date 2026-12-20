/**
 * Department leader synchronisation (board Dec 2026): departments.
 * leader_person (list/detail display) and the people_departments
 * junction (role checks, guides writer gate) must never drift. Every
 * leader-changing path goes through here: set/clear the column, demote
 * other active leader junctions to member, upsert the leader junction
 * with denormalised branch/zone.
 */
import type { H3Event } from 'h3'
import { createItem, listItems, updateItem, type PortalScope } from './portal'
import { syncLeadershipFromDepartment } from './leadership-sync'

export async function syncDepartmentLeader(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string | null,
  placement: { branch: string | null; zone: string | null },
): Promise<void> {
  await updateItem(event, scope, 'departments', departmentId, {
    leader_person: personId,
  })
  const leaders = await listItems<Record<string, unknown>>(
    event,
    scope,
    'people_departments',
    {
      filter: {
        _and: [
          { departments: { _eq: departmentId } },
          { role: { _eq: 'leader' } },
          { status: { _eq: 'active' } },
        ],
      },
      fields: ['id', 'people'],
      limit: -1,
    },
  )
  for (const leader of leaders.data) {
    if (String(leader.people) !== personId) {
      await updateItem(event, scope, 'people_departments', String(leader.id), {
        role: 'member',
      })
    }
  }
  if (!personId) {
    await syncLeadershipFromDepartment(event, scope, departmentId, null).catch(() => {})
    return
  }
  const existing = await listItems<Record<string, unknown>>(
    event,
    scope,
    'people_departments',
    {
      filter: {
        _and: [{ departments: { _eq: departmentId } }, { people: { _eq: personId } }],
      },
      fields: ['id', 'status'],
      limit: 1,
    },
  )
  const current = existing.data[0]
  if (current && current.status !== 'active') {
    await updateItem(event, scope, 'people_departments', String(current.id), {
      status: 'active',
      role: 'leader',
      branch: placement.branch,
      zone: placement.zone,
    })
  } else if (current) {
    await updateItem(event, scope, 'people_departments', String(current.id), {
      role: 'leader',
      branch: placement.branch,
      zone: placement.zone,
    })
  } else {
    await createItem(event, scope, 'people_departments', {
      departments: departmentId,
      people: personId,
      role: 'leader',
      joined_at: new Date().toISOString().slice(0, 10),
      status: 'active',
      branch: placement.branch,
      zone: placement.zone,
    })
  }
  await syncLeadershipFromDepartment(event, scope, departmentId, personId).catch(() => {})
}
