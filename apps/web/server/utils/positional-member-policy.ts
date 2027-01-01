import type { H3Event } from 'h3'
import { listItems, type PortalScope } from './portal'

function actorPersonId(scope: PortalScope): string {
  return String(scope.session.user.personId ?? '')
}

function actorDepartmentRole(scope: PortalScope, departmentId: string): string {
  const assignment = scope.positionalAccess?.departments.find(
    (entry) => entry.id === departmentId,
  )
  return assignment?.role ?? ''
}

function forbidden(message: string): never {
  throw createError({
    statusCode: 403,
    statusMessage: message,
    data: { code: 'positional_member_forbidden' },
  })
}

async function membershipRole(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string,
): Promise<string> {
  const existing = await listItems<Record<string, unknown>>(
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
  return String(existing.data[0]?.role ?? '')
}

async function activeLeaderCount(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
): Promise<number> {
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
      fields: ['id'],
      limit: -1,
    },
  )
  return leaders.data.length
}

/**
 * Positional (member-account) role policy: an Assistant may manage ordinary
 * members but never assign, alter or remove the Leader, and may not change
 * their own role. A positional Leader cannot demote themselves directly.
 */
export async function assertPositionalMemberChange(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string,
  nextRole: string | null,
): Promise<void> {
  if (!scope.positionalOnly) return
  const actorRole = actorDepartmentRole(scope, departmentId)
  if (!actorRole) forbidden('Your role cannot change this team’s members')
  const existingRole = await membershipRole(event, scope, departmentId, personId)
  const normalizedNext = String(nextRole ?? '')
  const own = personId === actorPersonId(scope)
  if (actorRole === 'assistant') {
    if (normalizedNext === 'leader') {
      forbidden('Assistants cannot assign the Leader role')
    }
    if (existingRole === 'leader') {
      forbidden('Assistants cannot change the Leader')
    }
    if (own) {
      forbidden('Assistants cannot change their own role')
    }
  }
  if (
    actorRole === 'leader' &&
    own &&
    existingRole === 'leader' &&
    normalizedNext !== 'leader'
  ) {
    forbidden('Promote another leader before changing your own role')
  }
}

export async function assertPositionalMemberUnlink(
  event: H3Event,
  scope: PortalScope,
  departmentId: string,
  personId: string,
): Promise<void> {
  if (!scope.positionalOnly) return
  const actorRole = actorDepartmentRole(scope, departmentId)
  if (!actorRole) forbidden('Your role cannot remove members from this team')
  const existingRole = await membershipRole(event, scope, departmentId, personId)
  const own = personId === actorPersonId(scope)
  if (actorRole === 'assistant') {
    if (existingRole === 'leader') {
      forbidden('Assistants cannot remove the Leader')
    }
    if (own) forbidden('Assistants cannot remove themselves')
  }
  if (actorRole === 'leader' && own) {
    forbidden('Leaders cannot remove themselves')
  }
  if (existingRole === 'leader') {
    const leaders = await activeLeaderCount(event, scope, departmentId)
    if (leaders <= 1)
      forbidden('Choose another leader before removing the current leader')
  }
}
