import { DEFAULT_UNIT_REPORT_FIELDS, eventFormSchema, toEventPayload } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  requireCan,
  resolveBranch,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { notifyTelegramEventPublished } from '../../utils/telegram-notify'

const MAX_OCCURRENCES = 52

function addRecurrence(date: Date, recurrence: 'weekly' | 'monthly'): Date {
  const next = new Date(date)
  if (recurrence === 'weekly') {
    next.setUTCDate(next.getUTCDate() + 7)
    return next
  }
  const day = next.getUTCDate()
  next.setUTCDate(1)
  next.setUTCMonth(next.getUTCMonth() + 1)
  const lastDay = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
  ).getUTCDate()
  next.setUTCDate(Math.min(day, lastDay))
  return next
}

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'create')

  const parsed = eventFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const branch = resolveBranch(scope, form.branch, { allowAreaWide: true })
  const base = toEventPayload({ ...form, branch: branch ?? undefined })
  const registrationOpen =
    form.registration_mode === 'none' ? false : form.status === 'published'
  const reportFields = form.report_fields ?? [...DEFAULT_UNIT_REPORT_FIELDS]

  try {
    if (form.recurrence === 'none') {
      const created = await createItem<Record<string, unknown>>(event, scope, 'events', {
        ...base,
        report_fields: reportFields,
        is_series: false,
        series_id: null,
        registration_open: registrationOpen,
      })
      if (form.status === 'published') {
        void notifyTelegramEventPublished(event, {
          eventId: String(created.id),
          title: form.title,
          startAt: form.start_at,
          location: form.location ?? null,
          branchId: branch,
          areaId: scope.areaId,
        }).catch(() => undefined)
      }
      return { data: { ...created, id: String(created.id) } }
    }

    // A series is a parent container plus one ordinary event row per
    // occurrence. The parent is hidden from the public feed; the occurrences
    // are what attendees and reports see.
    const parent = await createItem<Record<string, unknown>>(event, scope, 'events', {
      ...base,
      report_fields: reportFields,
      is_series: true,
      series_id: null,
      // The container is staff-only; occurrences carry the public visibility.
      visibility: 'internal',
      recurrence: form.recurrence,
      recurrence_until: form.recurrence_until,
      registration_mode: 'none',
      feedback_enabled: false,
      feedback_whatsapp_mode: false,
      registration_open: false,
    })
    const parentId = String(parent.id)

    const start = new Date(form.start_at)
    const durationMs = new Date(form.end_at).getTime() - start.getTime()
    const until = new Date(`${form.recurrence_until}T23:59:59.999Z`)
    let expected = 0
    let probe = new Date(start)
    while (probe.getTime() <= until.getTime()) {
      expected += 1
      probe = addRecurrence(probe, form.recurrence)
    }
    if (expected > MAX_OCCURRENCES) {
      throwValidation({
        issues: [
          {
            path: ['recurrence_until'],
            message: `A series can create at most ${MAX_OCCURRENCES} occurrences at once`,
          },
        ],
      })
    }
    let cursor = new Date(start)
    let created = 0
    while (cursor.getTime() <= until.getTime()) {
      const occurrenceStart = new Date(cursor)
      const occurrenceEnd = new Date(cursor.getTime() + durationMs)
      await createItem<Record<string, unknown>>(event, scope, 'events', {
        ...base,
        report_fields: reportFields,
        start_at: occurrenceStart.toISOString(),
        end_at: occurrenceEnd.toISOString(),
        is_series: false,
        series_id: parentId,
        recurrence: 'none',
        recurrence_until: null,
        registration_mode: form.registration_mode,
        feedback_enabled: form.feedback_enabled,
        feedback_whatsapp_mode: form.feedback_whatsapp_mode,
        registration_open: registrationOpen,
      })
      created += 1
      cursor = addRecurrence(cursor, form.recurrence)
    }
    if (form.status === 'published') {
      void notifyTelegramEventPublished(event, {
        eventId: parentId,
        title: form.title,
        startAt: form.start_at,
        location: form.location ?? null,
        branchId: branch,
        areaId: scope.areaId,
      }).catch(() => undefined)
    }
    return {
      data: {
        ...parent,
        id: parentId,
        occurrences_created: created,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0021')
  }
})
