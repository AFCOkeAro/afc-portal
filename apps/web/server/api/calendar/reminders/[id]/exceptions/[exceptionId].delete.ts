import {
  loadCalendarReminderRows,
  reminderAppliesToScope,
  reminderScopeIndex,
} from '../../../../../utils/calendar-reminders'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import { directusFetch } from '../../../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../../../utils/portal'

/** DELETE /api/calendar/reminders/:id/exceptions/:exceptionId — restore one occurrence. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'calendar_reminders', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  const exceptionId = String(getRouterParam(event, 'exceptionId') ?? '')
  if (!id || !exceptionId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Reminder and exception ids are required',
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
    const existing = await directusFetch<{
      data: { id: string; reminder: string } | null
    }>(event, `/items/calendar_reminder_exceptions/${exceptionId}`, {
      accessToken: token,
      query: { fields: 'id,reminder' },
    }).catch(() => ({ data: null }))
    if (!existing.data || String(existing.data.reminder) !== id) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Exception not found',
        data: { code: 'exception_not_found' },
      })
    }
    await directusFetch(event, `/items/calendar_reminder_exceptions/${exceptionId}`, {
      method: 'DELETE',
      accessToken: token,
    })
    return { data: { id: exceptionId, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'calendar_reminder_store', '0241')
  }
})
