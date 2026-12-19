import { eventFormSchema, toEventPayload } from '@afc/shared'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  resolveBranch,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { areasForEventPatch, requireEventArea } from '../../utils/event-access'
import { notifyTelegramEventPublished } from '../../utils/telegram-notify'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  // Collaborators (AFC-880): a scoped write passes on the role grant, or
  // on every area the body touches. Unknown keys are details. The body is
  // read once here and reused below (the stream reads exactly once).
  const rawBody = (await readBody(event).catch(() => ({}))) as Record<string, unknown>
  if (!can(scope, 'events', 'update')) {
    for (const area of areasForEventPatch(rawBody)) {
      await requireEventArea(event, scope, id, area, {
        collection: 'events',
        action: 'update',
      })
    }
  }
  // AFC-566: every store call below hits the 0021 event register. Map an
  // unreadable store to the named error, never a bare 500; deliberate 4xx
  // (scope 404s, validation) pass through.
  try {
    const existing = await findScopedItem<{
      id: string
      registration_mode?: string | null
      status?: string | null
      title?: string | null
      start_at?: string | null
      location?: string | null
      branch?: string | null
    }>(event, scope, 'events', id, {
      fields: [
        'id',
        'registration_mode',
        'status',
        'title',
        'start_at',
        'location',
        'branch',
      ],
      scope: eventScopeFilter(scope),
    })

    const body = rawBody
    if (
      Object.keys(body).length === 1 &&
      ['draft', 'published', 'closed', 'cancelled'].includes(String(body.status))
    ) {
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'events',
        id,
        {
          status: body.status,
          registration_open:
            existing.registration_mode === 'none' ? false : body.status === 'published',
        },
      )
      if (body.status === 'published' && existing.status !== 'published') {
        void notifyTelegramEventPublished(event, {
          eventId: id,
          title: String(existing.title ?? 'Event'),
          startAt: existing.start_at ? String(existing.start_at) : null,
          location: existing.location ? String(existing.location) : null,
          branchId: existing.branch ? String(existing.branch) : null,
          areaId: scope.areaId,
        }).catch(() => undefined)
      }
      return { data: updated }
    }

    const parsed = eventFormSchema.safeParse(body)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    const branch = resolveBranch(scope, form.branch, { allowAreaWide: true })
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'events',
      id,
      {
        ...toEventPayload({ ...form, branch: branch ?? undefined }),
        registration_open:
          form.registration_mode === 'none' ? false : form.status === 'published',
      },
    )
    if (form.status === 'published' && existing.status !== 'published') {
      void notifyTelegramEventPublished(event, {
        eventId: id,
        title: form.title,
        startAt: form.start_at,
        location: form.location ?? null,
        branchId: branch,
        areaId: scope.areaId,
      }).catch(() => undefined)
    }
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
