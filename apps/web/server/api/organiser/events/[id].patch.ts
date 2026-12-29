import { z } from 'zod'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../utils/organiser'
import { throwValidation } from '../../../utils/portal'

const patchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  summary: z.string().trim().max(4000).nullable().optional(),
  start_at: z.string().min(1).max(40).optional(),
  end_at: z.string().min(1).max(40).optional(),
  location: z.string().trim().max(300).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
})

/** PATCH /api/organiser/events/:id — organiser updates programme details. */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'details', access.readOnly)

  const parsed = patchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (form.title !== undefined) body.title = form.title
  if (form.summary !== undefined) body.summary = form.summary
  if (form.location !== undefined) body.location = form.location
  if (form.address !== undefined) body.address = form.address
  if (form.start_at !== undefined) {
    const d = new Date(form.start_at)
    if (Number.isNaN(d.getTime())) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Start must be a valid date and time',
        data: { code: 'validation_error', fields: { start_at: 'Invalid date' } },
      })
    }
    body.start_at = d.toISOString()
  }
  if (form.end_at !== undefined) {
    const d = new Date(form.end_at)
    if (Number.isNaN(d.getTime())) {
      throw createError({
        statusCode: 400,
        statusMessage: 'End must be a valid date and time',
        data: { code: 'validation_error', fields: { end_at: 'Invalid date' } },
      })
    }
    body.end_at = d.toISOString()
  }
  const start = new Date(String(body.start_at ?? access.event.start_at ?? ''))
  const end = new Date(String(body.end_at ?? access.event.end_at ?? ''))
  if (
    Number.isFinite(start.getTime()) &&
    Number.isFinite(end.getTime()) &&
    end.getTime() < start.getTime()
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The end must be after the start',
      data: { code: 'validation_error', fields: { end_at: 'End must be after start' } },
    })
  }
  if (Object.keys(body).length <= 1) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update',
      data: { code: 'validation_error' },
    })
  }
  const updated = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/events/${id}`,
    { method: 'PATCH', body },
  )
  return { data: { ...updated.data, id: String(updated.data?.id ?? id) } }
})
