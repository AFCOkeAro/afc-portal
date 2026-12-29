import { z } from 'zod'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'
import {
  notifyTelegramPeople,
  telegramPortalLink,
} from '../../../../utils/telegram-notify'

const CATEGORIES = ['update', 'session', 'meal', 'urgent', 'general'] as const

const schema = z.object({
  title: z.string().trim().max(160).optional().or(z.literal('')),
  body: z.string().trim().min(1, 'Write the announcement').max(1000),
  category: z.enum(CATEGORIES).default('update'),
  pinned: z.boolean().default(false),
  expires_at: z.string().datetime().nullable().optional(),
})

/**
 * POST /api/organiser/events/:id/announcements — publish a live attendee
 * update (next session, meal ready, urgent notice) and push it to linked
 * Telegram attendees. Best-effort push: the stored announcement is the source
 * of truth the attendee mini app polls.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'announcements', access.readOnly)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const now = new Date().toISOString()
  const created = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_announcements',
    {
      method: 'POST',
      body: {
        event: id,
        title: form.title?.trim() || null,
        body: form.body.trim(),
        category: form.category,
        pinned: form.pinned,
        is_active: true,
        published_at: now,
        expires_at: form.expires_at ?? null,
        created_by: access.context.userId,
        created_at: now,
        updated_at: now,
      },
    },
  ).catch((error) => {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 400,
      statusMessage: 'Could not publish that announcement',
      data: { code: 'announcement_create_failed' },
    })
  })
  let notified = 0
  try {
    const registrations = await organiserFetch<{
      data: Array<{ person?: string | null }>
    }>(event, '/items/event_registrations', {
      query: {
        filter: {
          event: { _eq: id },
          registration_status: { _neq: 'cancelled' },
          person: { _nnull: true },
        },
        fields: 'person',
        limit: -1,
      },
    })
    const personIds = [
      ...new Set(
        (registrations.data ?? [])
          .map((row) => (row.person ? String(row.person) : ''))
          .filter(Boolean),
      ),
    ]
    const eventTitle = String(access.event.title ?? 'Event')
    const lines = [
      `📣 ${eventTitle}`,
      ...(form.title?.trim() ? [form.title.trim()] : []),
      form.body.trim(),
      '',
      `Open in Telegram: ${telegramPortalLink(event, '/telegram/app')}`,
    ]
    notified = await notifyTelegramPeople(event, personIds, lines.join('\n'))
  } catch {
    // Best-effort push: the stored announcement is still readable in the app.
  }
  return {
    data: {
      ...created.data,
      id: String(created.data.id),
      notified,
    },
  }
})
