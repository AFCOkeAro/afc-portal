import { calendarReminderPatchSchema, calendarReminderRuleIssues } from '@afc/shared'
import {
  loadCalendarReminderRows,
  reminderAppliesToScope,
  reminderScopeIndex,
  resolveReminderPlacement,
} from '../../../utils/calendar-reminders'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

/** PATCH /api/calendar/reminders/:id — edit a series, pause/resume it or change scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'calendar_reminders', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A reminder id is required' })
  const parsed = calendarReminderPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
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
    const placement =
      form.branch !== undefined || form.zone !== undefined || form.area !== undefined
        ? await resolveReminderPlacement(event, scope, {
            branch: form.branch !== undefined ? form.branch : current.branch,
            zone: form.zone !== undefined ? form.zone : current.zone,
            area: form.area !== undefined ? form.area : current.area,
          })
        : { branch: current.branch, zone: current.zone, area: current.area }
    const merged = {
      ...current,
      ...form,
      branch: placement.branch,
      zone: placement.zone,
      area: placement.area,
    }
    const issues = calendarReminderRuleIssues(merged)
    if (issues.length > 0) {
      throw createError({
        statusCode: 422,
        statusMessage: issues[0],
        data: { code: 'invalid_reminder_rule', issues },
      })
    }
    const token = await directusAdminToken(event)
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    for (const key of [
      'title',
      'notes',
      'category',
      'start_date',
      'end_date',
      'recurrence',
      'interval_count',
      'weekday',
      'day_of_month',
      'nth',
      'month',
      'start_time',
      'location',
      'is_active',
      'paused_from',
      'paused_until',
    ] as const) {
      if (form[key] !== undefined) patch[key] = form[key]
    }
    patch.branch = placement.branch
    patch.zone = placement.zone
    patch.area = placement.area
    const updated = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/calendar_reminders/${id}`,
      { method: 'PATCH', accessToken: token, body: patch },
    )
    return { data: { ...updated.data, id: String(updated.data.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'calendar_reminder_store', '0241')
  }
})
