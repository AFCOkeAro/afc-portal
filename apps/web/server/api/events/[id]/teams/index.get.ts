import { createError } from 'h3'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../../utils/portal'

/**
 * GET /api/events/:id/teams — teams plus the participant rows the allocation
 * screen needs (name, gender, current team). Staff-only and event-scoped.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')
  requireCan(scope, 'event_registrations', 'read')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })

  const teams = await listItems<Record<string, unknown>>(event, scope, 'event_teams', {
    filter: { event: { _eq: id } },
    fields: ['id', 'name', 'color_name', 'color_hex', 'gender_scope', 'sort'],
    sort: 'sort,name',
    limit: -1,
  })
  const registrations = await listItems<Record<string, unknown>>(
    event,
    scope,
    'event_registrations',
    {
      filter: { event: { _eq: id } },
      fields: [
        'id',
        'registrant_first_name',
        'registrant_last_name',
        'person',
        'registration_status',
        'team',
        'team_role',
      ],
      sort: 'registrant_last_name,registrant_first_name',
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
  const genders = new Map<string, string>()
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
      if (person.gender) genders.set(String(person.id), person.gender)
    }
  }

  const counts = new Map<string, number>()
  for (const row of registrations.data) {
    const team = String(row.team ?? '')
    if (team) counts.set(team, (counts.get(team) ?? 0) + 1)
  }

  return {
    data: {
      teams: teams.data.map((row) => ({
        ...row,
        id: String(row.id),
        member_count: counts.get(String(row.id)) ?? 0,
      })),
      participants: registrations.data.map((row) => ({
        id: String(row.id),
        name: `${row.registrant_first_name ?? ''} ${row.registrant_last_name ?? ''}`.trim(),
        person: row.person ? String(row.person) : null,
        gender: genders.get(String(row.person ?? '')) ?? 'unknown',
        registration_status: row.registration_status,
        team: row.team ? String(row.team) : null,
        team_role: row.team_role ? String(row.team_role) : 'member',
      })),
    },
  }
})
