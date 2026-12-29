import { resourceFormSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'

/** POST /api/organiser/events/:id/resources — share a resource (resources area). */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'resources', access.readOnly)
  const parsed = resourceFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.speaker) {
    const sp = await organiserFetch<{ data: { event?: string | null } }>(
      event,
      `/items/event_speakers/${form.speaker}`,
      { query: { fields: 'event' } },
    ).catch(() => null)
    if (!sp?.data || String(sp.data.event ?? '') !== id) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That speaker is not booked on this event',
        data: { code: 'validation_error', fields: { speaker: 'Not on this event' } },
      })
    }
  }
  if (form.session) {
    const session = await organiserFetch<{ data: { event?: string | null } }>(
      event,
      `/items/attendance_sessions/${form.session}`,
      { query: { fields: 'event' } },
    ).catch(() => null)
    if (!session?.data || String(session.data.event ?? '') !== id) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That session is not part of this event',
        data: { code: 'validation_error', fields: { session: 'Not on this event' } },
      })
    }
  }
  const now = new Date().toISOString()
  const created = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_resources',
    {
      method: 'POST',
      body: {
        event: id,
        branch: access.branch,
        zone: access.zone,
        speaker: form.speaker ?? null,
        session_id: form.session ?? null,
        title: form.title,
        source_type: form.source_type,
        kind: form.kind,
        url: form.source_type === 'link' ? (form.url?.trim() ?? null) : null,
        file_id: form.source_type === 'upload' ? (form.file_id ?? null) : null,
        visibility: form.visibility,
        allowed_roles: form.allowed_roles,
        status: 'pending',
        created_by: access.context.userId,
        created_at: now,
      },
    },
  )
  return { data: { ...created.data, id: String(created.data.id) } }
})
