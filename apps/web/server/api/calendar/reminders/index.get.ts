import {
  loadCalendarReminderExceptions,
  loadCalendarReminderRows,
  reminderAppliesToScope,
  reminderScopeIndex,
} from '../../../utils/calendar-reminders'
import { getPortalScope, requireCan } from '../../../utils/portal'

/**
 * GET /api/calendar/reminders — reminder series + per-occurrence exceptions
 * visible to the caller's scope, for the calendar management panel.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'calendar_reminders', 'read')
  const [rows, exceptions, index] = await Promise.all([
    loadCalendarReminderRows(event),
    loadCalendarReminderExceptions(event),
    reminderScopeIndex(event, scope),
  ])
  const visible = rows.filter((row) => reminderAppliesToScope(row, index))
  const visibleIds = new Set(visible.map((row) => String(row.id)))
  const exceptionsByReminder = new Map<
    string,
    Array<{
      id: string
      occurrence_date: string
      action: 'moved' | 'cancelled'
      moved_to: string | null
      moved_time: string | null
      note: string | null
    }>
  >()
  for (const exception of exceptions) {
    if (!visibleIds.has(String(exception.reminder))) continue
    const list = exceptionsByReminder.get(String(exception.reminder)) ?? []
    list.push({
      id: String(exception.id),
      occurrence_date: exception.occurrence_date,
      action: exception.action,
      moved_to: exception.moved_to,
      moved_time: exception.moved_time ?? null,
      note: exception.note,
    })
    exceptionsByReminder.set(String(exception.reminder), list)
  }
  return {
    data: visible.map((row) => ({
      ...row,
      id: String(row.id),
      exceptions: exceptionsByReminder.get(String(row.id)) ?? [],
    })),
  }
})
