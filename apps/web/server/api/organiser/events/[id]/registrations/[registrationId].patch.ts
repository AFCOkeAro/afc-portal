import { z } from 'zod'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'

const schema = z.object({
  registration_status: z.enum([
    'pending',
    'confirmed',
    'attended',
    'waitlisted',
    'cancelled',
  ]),
})

/**
 * PATCH /api/organiser/events/:id/registrations/:registrationId — update a
 * registration status / check-in (registration area). The registration must
 * belong to this event.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const regId = String(getRouterParam(event, 'registrationId') ?? '')
  if (!id || !regId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event id and registration id are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'registration', access.readOnly)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)

  const existing = await organiserFetch<{
    data: { id: string; event?: string | null; registration_status?: string | null }
  }>(event, `/items/event_registrations/${regId}`, {
    query: { fields: 'id,event,registration_status' },
  }).catch(() => null)
  if (!existing?.data || String(existing.data.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That registration is not on this event',
      data: { code: 'not_found' },
    })
  }
  const status = parsed.data.registration_status
  const now = new Date().toISOString()
  const body: Record<string, unknown> = {
    registration_status: status,
    updated_at: now,
  }
  if (status === 'attended') {
    body.checked_in_at = now
    body.check_in_method = 'staff'
    body.checked_in_by = access.context.userId
  } else if (existing.data.registration_status === 'attended') {
    body.checked_in_at = null
    body.check_in_method = null
    body.check_in_device = null
    body.checked_in_by = null
  }
  const updated = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_registrations/${regId}`,
    { method: 'PATCH', body },
  )
  return { data: { ...updated.data, id: String(updated.data?.id ?? regId) } }
})
