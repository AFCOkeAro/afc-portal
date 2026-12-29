import { createError } from 'h3'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  updateItem,
} from '../../../../utils/portal'

const HEX_RE = /^#[0-9a-fA-F]{6}$/

async function scopedTeam(
  event: Parameters<typeof findScopedItem>[0],
  scope: Awaited<ReturnType<typeof getPortalScope>>,
  eventId: string,
  teamId: string,
) {
  await findScopedItem(event, scope, 'events', eventId, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  return findScopedItem<{ id: string; event: string }>(
    event,
    scope,
    'event_teams',
    teamId,
    {
      fields: ['id', 'event'],
    },
  )
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  const eventId = getRouterParam(event, 'id')
  const teamId = getRouterParam(event, 'teamId')
  if (!eventId || !teamId)
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and team ids are required',
    })
  await scopedTeam(event, scope, eventId, teamId)

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 60)
    if (!name)
      throw createError({ statusCode: 400, statusMessage: 'Give the team a name' })
    patch.name = name
  }
  if (body.color_name !== undefined)
    patch.color_name = String(body.color_name).trim().slice(0, 40) || null
  if (body.color_hex !== undefined) {
    const hex = String(body.color_hex).trim()
    patch.color_hex = HEX_RE.test(hex) ? hex.toUpperCase() : null
  }
  if (body.gender_scope !== undefined) {
    const value = String(body.gender_scope)
    if (!['mixed', 'male', 'female'].includes(value))
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose mixed, male or female',
      })
    patch.gender_scope = value
  }
  if (body.sort !== undefined) patch.sort = Number(body.sort) || 0
  if (Object.keys(patch).length === 0)
    throw createError({ statusCode: 400, statusMessage: 'Nothing to update' })

  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'event_teams',
    teamId,
    patch,
  )
  return { data: updated }
})
