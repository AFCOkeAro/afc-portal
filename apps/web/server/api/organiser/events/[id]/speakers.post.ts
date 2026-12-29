import { speakerFormSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'

/** POST /api/organiser/events/:id/speakers — book a speaker (speakers area). */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'speakers', access.readOnly)
  const parsed = speakerFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.person) {
    const person = await organiserFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/people/${form.person}`,
      { query: { fields: 'id' } },
    ).catch(() => null)
    if (!person?.data) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That person was not found in the church database',
        data: { code: 'validation_error', fields: { person: 'Unknown person' } },
      })
    }
  }
  const now = new Date().toISOString()
  try {
    const created = await organiserFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/event_speakers',
      {
        method: 'POST',
        body: {
          event: id,
          branch: access.branch,
          zone: access.zone,
          person: form.person ?? null,
          external_name: form.external_name?.trim() || null,
          status: form.status,
          special_requests: form.special_requests ?? null,
          bio: form.bio ?? null,
          email: form.email?.trim() || null,
          phone: form.phone?.trim() || null,
          sex: form.sex ?? null,
          created_by: access.context.userId,
          created_at: now,
        },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 400,
      statusMessage: 'That speaker is already booked for this event',
      data: { code: 'duplicate_booking' },
    })
  }
})
