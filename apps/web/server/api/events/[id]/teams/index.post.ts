import { createError } from 'h3'
import {
  createItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
} from '../../../../utils/portal'

const HEX_RE = /^#[0-9a-fA-F]{6}$/

/** POST /api/events/:id/teams — create one team. */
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
  const name = String(body.name ?? '')
    .trim()
    .slice(0, 60)
  if (!name) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Give the team a name',
      data: { code: 'validation_error', fields: { name: 'Name is required' } },
    })
  }
  const colorHex = String(body.color_hex ?? '').trim()
  const genderScope = String(body.gender_scope ?? 'mixed')
  if (!['mixed', 'male', 'female'].includes(genderScope)) {
    throw createError({ statusCode: 400, statusMessage: 'Choose mixed, male or female' })
  }
  const existing = await listItems<{ sort: number | null }>(event, scope, 'event_teams', {
    filter: { event: { _eq: id } },
    fields: ['sort'],
    sort: '-sort',
    limit: 1,
  })
  const created = await createItem<Record<string, unknown>>(event, scope, 'event_teams', {
    event: id,
    name,
    color_name:
      String(body.color_name ?? '')
        .trim()
        .slice(0, 40) || null,
    color_hex: HEX_RE.test(colorHex) ? colorHex.toUpperCase() : null,
    gender_scope: genderScope,
    sort: Number(existing.data[0]?.sort ?? 0) + 1,
  })
  return { data: { ...created, id: String(created.id) } }
})
