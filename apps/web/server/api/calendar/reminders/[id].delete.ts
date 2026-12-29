import {
  loadCalendarReminderRows,
  reminderAppliesToScope,
  reminderScopeIndex,
} from '../../../utils/calendar-reminders'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan, throwStoreUnavailable } from '../../../utils/portal'

/** DELETE /api/calendar/reminders/:id — remove a reminder series and its exceptions. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'calendar_reminders', 'delete')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A reminder id is required' })
  try {
    const [rows, index] = await Promise.all([
      loadCalendarReminderRows(event),
      reminderScopeIndex(event, scope),
    ])
    const current = rows.find((row) => String(row.id) === id)
    if (!current || !reminderAppliesToScope(current, index)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'Reminder not found in your scope',
        data: { code: 'reminder_not_found' },
      })
    }
    const token = await directusAdminToken(event)
    await directusFetch(event, `/items/calendar_reminders/${id}`, {
      method: 'DELETE',
      accessToken: token,
    })
    return { data: { id, deleted: true } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'calendar_reminder_store', '0241')
  }
})
