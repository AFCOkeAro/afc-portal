import { z } from 'zod'
import { requireEventArea } from '../../../../utils/event-access'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

const schema = z.object({
  registration_id: z.string().uuid(),
})

/**
 * POST /api/events/:id/check-in/undo — undo an attendee's event check-in from
 * the staff desk. Restores the registration to Confirmed and clears every
 * check-in attribution column; requires the same registration update grant
 * (or writable organiser registration area) as check-in.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const scope = await getPortalScope(event)
  await requireEventArea(event, scope, id, 'registration', {
    collection: 'event_registrations',
    action: 'update',
  })
  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }

  const parsed = schema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!parsed.success) throwValidation(parsed.error)

  let current: Record<string, unknown>
  try {
    current = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'event_registrations',
      parsed.data.registration_id,
      {
        fields: ['id', 'event', 'registration_status', 'checked_in_at'],
        scope: { event: { _eq: id } },
      },
    )
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
  if (String(current.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That registration is not on this event',
      data: { code: 'not_found' },
    })
  }
  if (String(current.registration_status ?? '') !== 'attended') {
    throw createError({
      statusCode: 409,
      statusMessage: 'That registration is not checked in',
      data: { code: 'not_checked_in' },
    })
  }

  const now = new Date().toISOString()
  try {
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_registrations',
      String(current.id),
      {
        registration_status: 'confirmed',
        checked_in_at: null,
        check_in_method: null,
        check_in_device: null,
        checked_in_by: null,
        updated_at: now,
      },
    )
    return {
      data: { ...updated, id: String(updated.id ?? current.id) },
      meta: { undone_at: now, previous_checked_in_at: current.checked_in_at ?? null },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
