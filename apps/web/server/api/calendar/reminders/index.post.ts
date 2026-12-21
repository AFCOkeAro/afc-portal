import { calendarReminderCreateSchema, calendarReminderRuleIssues } from '@afc/shared'
import {
  resolveReminderPlacement,
  type CalendarReminderRow,
} from '../../../utils/calendar-reminders'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

/**
 * POST /api/calendar/reminders — create a lightweight calendar reminder
 * series (recurring placeholder without a full event).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'calendar_reminders', 'create')
  const parsed = calendarReminderCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const issues = calendarReminderRuleIssues(form)
  if (issues.length > 0) {
    throw createError({
      statusCode: 422,
      statusMessage: issues[0],
      data: { code: 'invalid_reminder_rule', issues },
    })
  }
  try {
    const placement = await resolveReminderPlacement(event, scope, {
      branch: form.branch,
      zone: form.zone,
      area: form.area,
    })
    const token = await directusAdminToken(event)
    const now = new Date().toISOString()
    const created = await directusFetch<{ data: CalendarReminderRow }>(
      event,
      '/items/calendar_reminders',
      {
        method: 'POST',
        accessToken: token,
        body: {
          title: form.title,
          notes: form.notes ?? null,
          category: form.category,
          branch: placement.branch,
          zone: placement.zone,
          area: placement.area,
          start_date: form.start_date,
          end_date: form.end_date ?? null,
          recurrence: form.recurrence,
          interval_count: form.interval_count ?? 1,
          weekday: form.weekday ?? null,
          day_of_month: form.day_of_month ?? null,
          nth: form.nth ?? null,
          month: form.month ?? null,
          start_time: form.start_time ?? null,
          location: form.location ?? null,
          is_active: form.is_active !== false,
          paused_from: form.paused_from ?? null,
          paused_until: form.paused_until ?? null,
          created_by: scope.session.user.id,
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'calendar_reminder_store', '0241')
  }
})
