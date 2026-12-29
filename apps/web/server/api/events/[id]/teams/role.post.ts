import { createError } from 'h3'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { directusFetch } from '../../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../../utils/portal'

/**
 * POST /api/events/:id/teams/role — set one participant as team leader,
 * assistant or ordinary member. A team has at most one leader and one
 * assistant; choosing a new holder clears the previous one.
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
  const registrationId = String(body.registration ?? '')
  const role = String(body.role ?? 'member')
  if (!['member', 'leader', 'assistant'].includes(role)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose member, leader or assistant',
    })
  }
  const token = await directusAdminToken(event)
  const registration = await directusFetch<{
    data: Array<{ id: string; event: string; team: string | null }>
  }>(event, '/items/event_registrations', {
    accessToken: token,
    query: {
      filter: { id: { _eq: registrationId }, event: { _eq: id } },
      fields: 'id,event,team',
      limit: 1,
    },
  }).then((response) => response.data[0] ?? null)
  if (!registration) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That participant is not on this event',
    })
  }
  if (role !== 'member' && !registration.team) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Assign the participant to a team first',
    })
  }
  if (role !== 'member' && registration.team) {
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/event_registrations',
      {
        accessToken: token,
        query: {
          filter: {
            team: { _eq: registration.team },
            team_role: { _eq: role },
            id: { _neq: registrationId },
          },
          fields: 'id',
          limit: 10,
        },
      },
    )
    for (const row of existing.data) {
      await directusFetch(event, `/items/event_registrations/${row.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: { team_role: 'member' },
      })
    }
  }
  await directusFetch(event, `/items/event_registrations/${registrationId}`, {
    method: 'PATCH',
    accessToken: token,
    body: { team_role: role },
  })
  return { data: { registration: registrationId, role } }
})
