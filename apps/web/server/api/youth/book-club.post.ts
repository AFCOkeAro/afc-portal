import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  quarter: z.string().trim().min(4).max(20),
  book_title: optional(300),
  author: optional(200),
  facilitator: optional(200),
  meeting_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish()
    .or(z.literal(''))
    .transform((value) => (value ? value : null)),
  attendance_count: z.coerce.number().int().min(0).max(100000).default(0),
  review_notes: optional(8000),
  status: z.enum(['planned', 'completed', 'cancelled']).default('planned'),
})

/** POST /api/youth/book-club — create/update a quarterly book club review. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit book club records',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  const now = new Date().toISOString()
  const body = {
    quarter: form.quarter,
    book_title: form.book_title,
    author: form.author,
    facilitator: form.facilitator,
    meeting_date: form.meeting_date,
    attendance_count: form.attendance_count,
    review_notes: form.review_notes,
    status: form.status,
    updated_at: now,
  }
  try {
    if (form.id) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_book_club_quarters/${form.id}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_book_club_quarters',
      {
        method: 'POST',
        accessToken: token,
        body: {
          ...body,
          created_by: scope.session.user.id,
          created_at: now,
        },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    if ((error as { code?: string })?.code === '23505') {
      throw createError({
        statusCode: 409,
        statusMessage: 'A book club record already exists for that quarter',
        data: { code: 'duplicate_quarter' },
      })
    }
    throwStoreUnavailable(error, 'youth_book_club', '0196')
  }
})
