import { z } from 'zod'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'
import { collaboratorHasArea } from '../../../../utils/event-access'

const patchSchema = z.object({
  status: z.enum(['new', 'approved', 'hidden']),
})

/**
 * PATCH /api/events/:id/testimonies/:testimonyId — moderate a testimony
 * (0174): approve it for quoting, hide it from the list, or reopen.
 * Events:update or a details collaborator; the testimony must belong
 * to this event.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const testimonyId = getRouterParam(event, 'testimonyId')
  if (!id || !testimonyId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and testimony are required',
    })

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'details')
  if (!scope.isArea && !collaboratorOk) {
    if (!can(scope, 'events', 'update')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Your role cannot moderate testimonies on this event',
        data: { code: 'forbidden' },
      })
    }
  }

  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const belonging = await listItems<{ id: string }>(event, scope, 'event_testimonies', {
      filter: {
        _and: [{ id: { _eq: testimonyId } }, { event: { _eq: id } }],
      },
      fields: ['id'],
      limit: 1,
    })
    if (!belonging.data[0]) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That testimony is not on this event',
        data: { code: 'not_found' },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_testimonies',
      testimonyId,
      { status: parsed.data.status },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'testimony_store', '0174')
  }
})
