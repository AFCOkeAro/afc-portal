import { calendarReminderExceptionSchema } from '@afc/shared'
import {
  loadCalendarReminderExceptions,
  loadCalendarReminderRows,
  reminderAppliesToScope,
  reminderScopeIndex,
} from '../../../../utils/calendar-reminders'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { directusFetch } from '../../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../utils/portal'

/**
 * POST /api/calendar/reminders/:id/exceptions — move or cancel one occurrence
 * of a repeating reminder without changing the series rule.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'calendar_reminders', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A reminder id is required' })
  const parsed = calendarReminderExceptionSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.action === 'moved' && !form.moved_to) {
    throw createError({
      statusCode: 422,
      statusMessage: 'A moved occurrence needs the new date',
      data: { code: 'moved_to_required' },
    })
  }
  if (form.action === 'cancelled' && form.moved_to) {
    throw createError({
      statusCode: 422,
      statusMessage: 'A cancelled occurrence cannot carry a new date',
      data: { code: 'moved_to_forbidden' },
    })
  }
  try {
    const [rows, index] = await Promise.all([
      loadCalendarReminderRows(event),
      reminderScopeIndex(event, scope),
    ])
    const reminder = rows.find((row) => String(row.id) === id)
    if (!reminder || !reminderAppliesToScope(reminder, index)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Reminder not found in your scope',
        data: { code: 'reminder_not_found' },
      })
    }
    const token = await directusAdminToken(event)
    const existing = (await loadCalendarReminderExceptions(event, [id])).find(
      (row) => String(row.occurrence_date) === form.occurrence_date,
    )
    const body = {
      reminder: id,
      occurrence_date: form.occurrence_date,
      action: form.action,
      moved_to: form.action === 'moved' ? (form.moved_to ?? null) : null,
      moved_time: form.action === 'moved' ? (form.moved_time ?? null) : null,
      note: form.note ?? null,
      created_by: scope.session.user.id,
    }
    const saved = existing
      ? await directusFetch<{ data: Record<string, unknown> }>(
          event,
          `/items/calendar_reminder_exceptions/${existing.id}`,
          {
            method: 'PATCH',
            accessToken: token,
            body: {
              action: body.action,
              moved_to: body.moved_to,
              moved_time: body.moved_time,
              note: body.note,
            },
          },
        )
      : await directusFetch<{ data: Record<string, unknown> }>(
          event,
          '/items/calendar_reminder_exceptions',
          { method: 'POST', accessToken: token, body },
        )
    return { data: { ...saved.data, id: String(saved.data.id ?? existing?.id ?? '') } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'calendar_reminder_store', '0241')
  }
})
