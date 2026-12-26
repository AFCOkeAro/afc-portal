import { z } from 'zod'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../../utils/organiser'
import { directusAdminToken } from '../../../../../../utils/directus-admin'
import { enqueueBadgePrintJob } from '../../../../../../utils/event-badge-print'
import { throwStoreUnavailable, throwValidation } from '../../../../../../utils/portal'

const schema = z.object({
  reprint: z.boolean().optional().default(true),
})

/**
 * POST /api/organiser/events/:id/registrations/:registrationId/badge-reprint
 * Queue a badge reprint for a checked-in participant from the organiser
 * workspace. Requires writable `registration` collaborator access.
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
  const parsed = schema.safeParse((await readBody(event).catch(() => ({}))) ?? {})
  if (!parsed.success) throwValidation(parsed.error)

  const existing = await organiserFetch<{
    data: {
      id: string
      event?: string | null
      ticket_code?: string | null
      registrant_first_name?: string | null
      registrant_last_name?: string | null
      registration_status?: string | null
      participant_category?: string | null
      branch?: string | null
      team?: string | null
    } | null
  }>(event, `/items/event_registrations/${regId}`, {
    query: {
      fields:
        'id,event,ticket_code,registrant_first_name,registrant_last_name,registration_status,participant_category,branch,team',
    },
  }).catch(() => ({ data: null }))
  if (!existing?.data || String(existing.data.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That registration is not on this event',
      data: { code: 'not_found' },
    })
  }

  try {
    const token = await directusAdminToken(event)
    const result = await enqueueBadgePrintJob(event, token, {
      eventId: id,
      registration: existing.data,
      reprint: parsed.data.reprint !== false,
      source: parsed.data.reprint === false ? 'staff' : 'reprint',
      requestedBy: access.context.userId,
    })
    return { data: result.data, meta: result.meta }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
