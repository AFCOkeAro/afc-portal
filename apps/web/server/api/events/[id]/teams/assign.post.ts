import { createError } from 'h3'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  updateItem,
} from '../../../../utils/portal'
import { assignTeams } from '../../../../utils/event-teams'

/**
 * POST /api/events/:id/teams/assign
 *
 * `{ auto: true }` shuffles and round-robins all non-cancelled participants
 * across the event's teams. `{ assignments: [{ registration, team }] }` is the
 * manual override. Either way, one team per participant.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const teams = await listItems<{
    id: string
    gender_scope: 'mixed' | 'male' | 'female'
  }>(event, scope, 'event_teams', {
    filter: { event: { _eq: id } },
    fields: ['id', 'gender_scope'],
    limit: -1,
  })
  if (teams.data.length === 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Create at least one team before assigning participants',
      data: { code: 'no_teams' },
    })
  }

  const updates: Array<{ registration: string; team: string | null }> = []
  if (body.auto === true) {
    const registrations = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_registrations',
      {
        filter: {
          event: { _eq: id },
          registration_status: { _neq: 'cancelled' },
        },
        fields: ['id', 'person'],
        limit: -1,
      },
    )
    const personIds = [
      ...new Set(
        registrations.data
          .map((row) => String(row.person ?? ''))
          .filter((value) => value !== ''),
      ),
    ]
    const genders = new Map<string, 'male' | 'female' | 'unknown'>()
    if (personIds.length > 0) {
      const people = await listItems<{ id: string; gender: string | null }>(
        event,
        scope,
        'people',
        {
          filter: { id: { _in: personIds } },
          fields: ['id', 'gender'],
          limit: -1,
        },
      )
      for (const person of people.data) {
        genders.set(
          String(person.id),
          person.gender === 'male' || person.gender === 'female'
            ? person.gender
            : 'unknown',
        )
      }
    }
    const map = assignTeams(
      registrations.data.map((row) => ({
        id: String(row.id),
        gender: genders.get(String(row.person ?? '')) ?? 'unknown',
      })),
      teams.data,
    )
    for (const [registration, team] of map) updates.push({ registration, team })
  } else if (Array.isArray(body.assignments)) {
    const validTeams = new Set(teams.data.map((team) => String(team.id)))
    for (const raw of body.assignments as Array<Record<string, unknown>>) {
      const registration = String(raw.registration ?? '')
      const team = raw.team === null || raw.team === '' ? null : String(raw.team)
      if (!registration || (team !== null && !validTeams.has(team))) {
        throw createError({
          statusCode: 400,
          statusMessage: 'One assignment points at a team outside this event',
        })
      }
      updates.push({ registration, team })
    }
  } else {
    throw createError({
      statusCode: 400,
      statusMessage: 'Send auto:true or assignments[]',
    })
  }

  const now = new Date().toISOString()
  for (const update of updates) {
    await updateItem(event, scope, 'event_registrations', update.registration, {
      team: update.team,
      team_assigned_at: update.team ? now : null,
    })
  }
  return {
    data: {
      assigned: updates.filter((row) => row.team).length,
      teams: teams.data.length,
    },
  }
})
