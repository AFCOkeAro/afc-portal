import { z } from 'zod'
import { COLLABORATOR_AREAS } from '@afc/shared'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

const patchSchema = z.object({
  areas: z.array(z.enum(COLLABORATOR_AREAS)).min(1).max(6),
})

/**
 * PATCH /api/events/:id/collaborators/:collaboratorId — change an
 * organiser's access areas (0174). Events:update only; the row must
 * belong to this event (verified via the scoped event read + row fetch
 * through the event filter).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'update')
  const id = getRouterParam(event, 'id')
  const collaboratorId = getRouterParam(event, 'collaboratorId')
  if (!id || !collaboratorId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and organiser are required',
    })

  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const areas = parsed.data?.areas ?? []
    const belonging = await listItems<{ id: string }>(
      event,
      scope,
      'event_collaborators',
      {
        filter: {
          _and: [{ id: { _eq: collaboratorId } }, { event: { _eq: id } }],
        },
        fields: ['id'],
        limit: 1,
      },
    )
    if (!belonging.data[0]) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That organiser is not on this event',
        data: { code: 'not_found' },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_collaborators',
      collaboratorId,
      { areas },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'collaborator_store', '0060')
  }
})
