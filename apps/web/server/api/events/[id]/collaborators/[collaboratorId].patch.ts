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
  areas: z.array(z.enum(COLLABORATOR_AREAS)).min(1).max(8).optional(),
  read_only_areas: z.array(z.enum(COLLABORATOR_AREAS)).max(8).optional(),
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
    const belonging = await listItems<{
      id: string
      areas?: unknown
      read_only_areas?: unknown
    }>(event, scope, 'event_collaborators', {
      filter: {
        _and: [{ id: { _eq: collaboratorId } }, { event: { _eq: id } }],
      },
      fields: ['id', 'areas', 'read_only_areas'],
      limit: 1,
    })
    const existing = belonging.data[0]
    if (!existing) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That organiser is not on this event',
        data: { code: 'not_found' },
      })
    }
    const existingAreas = Array.isArray(existing.areas)
      ? existing.areas.filter((a): a is string => typeof a === 'string')
      : []
    const existingReadOnly = Array.isArray(existing.read_only_areas)
      ? existing.read_only_areas.filter((a): a is string => typeof a === 'string')
      : []
    const areas = parsed.data.areas ?? existingAreas
    const requestedReadOnly = parsed.data.read_only_areas ?? existingReadOnly
    if (requestedReadOnly.some((area) => !areas.includes(area))) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Read-only areas must be among the granted areas',
        data: {
          code: 'validation_error',
          fields: {
            read_only_areas: 'Read-only areas must be among the granted areas',
          },
        },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_collaborators',
      collaboratorId,
      { areas, read_only_areas: requestedReadOnly },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'collaborator_store', '0060')
  }
})
