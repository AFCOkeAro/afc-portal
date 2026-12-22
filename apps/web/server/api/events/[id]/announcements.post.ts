import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import { requireEventArea } from '../../../utils/event-access'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  throwValidation,
} from '../../../utils/portal'
import { notifyTelegramPeople, telegramPortalLink } from '../../../utils/telegram-notify'

const CATEGORIES = ['update', 'session', 'meal', 'urgent', 'general'] as const
const schema = z.object({
  title: z.string().trim().max(160).optional().or(z.literal('')),
  body: z.string().trim().min(1, 'Write the announcement').max(1000),
  category: z.enum(CATEGORIES).default('update'),
  pinned: z.boolean().default(false),
  expires_at: z.string().datetime().nullable().optional(),
})

/** POST /api/events/:id/announcements — publish an attendee update as staff. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  await requireEventArea(event, scope, id, 'announcements', {
    collection: 'events',
    action: 'update',
  })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = String(useRuntimeConfig(event).directusServerToken ?? '') || scope.token
  const eventRow = await findScopedItem<{ id: string; title?: string | null }>(
    event,
    scope,
    'events',
    id,
    { fields: ['id', 'title'], scope: eventScopeFilter(scope) },
  )
  const now = new Date().toISOString()
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_announcements',
    {
      method: 'POST',
      accessToken: token,
      body: {
        event: id,
        title: form.title?.trim() || null,
        body: form.body.trim(),
        category: form.category,
        pinned: form.pinned,
        is_active: true,
        published_at: now,
        expires_at: form.expires_at ?? null,
        created_by: scope.session.user.id,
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
    const registrations = await directusFetch<{
      data: Array<{ person?: string | null }>
    }>(event, '/items/event_registrations', {
      accessToken: token,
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
    const lines = [
      `📣 ${String(eventRow.title ?? 'Event')}`,
      ...(form.title?.trim() ? [form.title.trim()] : []),
      form.body.trim(),
      '',
      `Open in Telegram: ${telegramPortalLink(event, '/telegram/app')}`,
    ]
    notified = await notifyTelegramPeople(event, personIds, lines.join('\n'))
  } catch {
    // The stored announcement is still available in the attendee feed.
  }
  return {
    data: {
      ...created.data,
      id: String(created.data.id),
      notified,
    },
  }
})
