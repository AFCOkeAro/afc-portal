import { z } from 'zod'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'

const SESSION_TYPES = [
  'event',
  'breakout',
  'panel',
  'talk',
  'q_and_a',
  'workshop',
  'worship',
  'article_review',
  'interactive',
  'prayer_session',
  'keynote',
  'movie',
  'meal',
  'other',
] as const

const schema = z.object({
  session_name: z.string().trim().min(1).max(200),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  session_type: z.enum(SESSION_TYPES).default('event'),
  start_time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  end_time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  venue: z.string().trim().max(200).nullable().optional(),
  summary: z.string().trim().max(1000).nullable().optional(),
  public_visible: z.boolean().default(true),
})

/** POST /api/organiser/events/:id/sessions — add a schedule session. */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'schedule', access.readOnly)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.start_time && form.end_time && form.end_time <= form.start_time) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The end time must be after the start time',
      data: { code: 'validation_error', fields: { end_time: 'After start time' } },
    })
  }
  const now = new Date().toISOString()
  try {
    const created = await organiserFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/attendance_sessions',
      {
        method: 'POST',
        body: {
          event: id,
          branch: access.branch,
          zone: access.zone,
          session_name: form.session_name,
          session_date: form.session_date,
          session_type: form.session_type,
          start_time: form.start_time ?? null,
          end_time: form.end_time ?? null,
          venue: form.venue ?? null,
          summary: form.summary ?? null,
          public_visible: form.public_visible,
          recorded_by: access.context.userId,
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 400,
      statusMessage: 'Could not add that session',
      data: { code: 'session_create_failed' },
    })
  }
})
