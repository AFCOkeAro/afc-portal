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

function positionalActorRole(scope: PortalScope, departmentId: string): string {
  return (
    scope.positionalAccess?.departments.find((entry) => entry.id === departmentId)
      ?.role ?? ''
  )
}

async function positionalMembershipRole(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string,
): Promise<string> {
  const rows = await listItems<Record<string, unknown>>(
    event,
    scope,
    'people_departments',
    {
      filter: {
        _and: [
          { departments: { _eq: departmentId } },
          { people: { _eq: personId } },
          { status: { _eq: 'active' } },
        ],
      },
      fields: ['role'],
      limit: 1,
    },
  )
  return String(rows.data[0]?.role ?? '')
}

function forbidPositionalMember(message: string): never {
  throw createError({
    statusCode: 403,
    statusMessage: message,
    data: { code: 'positional_member_forbidden' },
  })
}

export async function assertPositionalMemberChange(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string,
  nextRole: string | null,
): Promise<void> {
  if (!scope.positionalOnly) return
  const actorRole = positionalActorRole(scope, departmentId)
  if (!actorRole) forbidPositionalMember('Your role cannot change this team’s members')
  const existingRole = await positionalMembershipRole(
    event,
    scope,
    departmentId,
    personId,
  )
  const next = String(nextRole ?? '')
  const own = personId === String(scope.session.user.personId ?? '')
  if (actorRole === 'assistant') {
    if (next === 'leader')
      forbidPositionalMember('Assistants cannot assign the Leader role')
    if (existingRole === 'leader')
      forbidPositionalMember('Assistants cannot change the Leader')
    if (own) forbidPositionalMember('Assistants cannot change their own role')
  }
  if (actorRole === 'leader' && own && existingRole === 'leader' && next !== 'leader') {
    forbidPositionalMember('Promote another leader before changing your own role')
  }
}

export async function assertPositionalMemberUnlink(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string,
): Promise<void> {
  if (!scope.positionalOnly) return
  const actorRole = positionalActorRole(scope, departmentId)
  if (!actorRole) forbidPositionalMember('Your role cannot remove members from this team')
  const existingRole = await positionalMembershipRole(
    event,
    scope,
    departmentId,
    personId,
  )
  const own = personId === String(scope.session.user.personId ?? '')
  if (actorRole === 'assistant') {
    if (existingRole === 'leader')
      forbidPositionalMember('Assistants cannot remove the Leader')
    if (own) forbidPositionalMember('Assistants cannot remove themselves')
  }
  if (actorRole === 'leader' && own)
    forbidPositionalMember('Leaders cannot remove themselves')
  if (existingRole === 'leader') {
    const rows = await listItems<Record<string, unknown>>(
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
        fields: ['id'],
        limit: -1,
      },
    )
    if (rows.data.length <= 1) {
      forbidPositionalMember('Choose another leader before removing the current leader')
    }
  }
}
