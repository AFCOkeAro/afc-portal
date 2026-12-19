import { z } from 'zod'
import {
  can,
  createItem,
  departmentScopeFilter,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  scopeZoneIds,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { collaboratorHasArea } from '../../../utils/event-access'
import {
  notifyTelegramDepartmentLeaders,
  telegramPortalLink,
} from '../../../utils/telegram-notify'
import { directusFetch } from '../../../utils/directus'
import { telegramBotServerToken } from '../../../utils/telegram-bot'

const submitSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  level: z.enum(['area', 'zone', 'branch', 'department']),
  unit_id: z.string().uuid().nullable().optional(),
  unit_label: z.string().trim().min(1).max(200),
  attendance: z.coerce.number().int().min(0).max(1000000),
  blessings: z.coerce.number().int().min(0).max(1000000).default(0),
  newcomers: z.coerce.number().int().min(0).max(1000000).default(0),
  answers: z
    .record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
    )
    .optional(),
})

/**
 * POST /api/events/:id/unit-reports — submit (or correct) one unit's
 * report for one day (0174). Scope: branch units need the branch in the
 * caller's grants, zone units a granted zone, area units area staff —
 * a branch organiser can only report for their own branch. One row per
 * (event, day, level, unit): re-submitting replaces it.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'registration')
  if (
    !can(scope, 'events', 'update') &&
    !can(scope, 'event_expenses', 'create') &&
    !collaboratorOk
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit unit reports for this event',
      data: { code: 'forbidden' },
    })
  }

  const parsed = submitSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  // Scope gate per level (fail-closed 403 naming the unit).
  if (form.level === 'branch') {
    if (!form.unit_id || (!scope.isArea && !scope.branchIds.includes(form.unit_id))) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only report for a branch in your scope',
        data: {
          code: 'unit_out_of_scope',
          fields: { unit_id: 'Pick a branch you can see' },
        },
      })
    }
  } else if (form.level === 'zone') {
    const zones = await scopeZoneIds(event, scope)
    if (!form.unit_id || (!scope.isArea && !zones.includes(form.unit_id))) {
      throw createError({
        statusCode: 403,
        statusMessage: 'You can only report for a zone in your scope',
        data: {
          code: 'unit_out_of_scope',
          fields: { unit_id: 'Pick a zone you can see' },
        },
      })
    }
  } else if (form.level === 'department') {
    if (!form.unit_id) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Choose a department in your scope',
        data: {
          code: 'unit_out_of_scope',
          fields: { unit_id: 'Pick a department you can see' },
        },
      })
    }
    try {
      await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        'departments',
        form.unit_id,
        {
          fields: ['id'],
          scope: departmentScopeFilter(scope),
        },
      )
    } catch (error) {
      if ((error as { statusCode?: number })?.statusCode === 404) {
        throw createError({
          statusCode: 403,
          statusMessage: 'You can only report for a department in your scope',
          data: {
            code: 'unit_out_of_scope',
            fields: { unit_id: 'Pick a department you can see' },
          },
        })
      }
      throw error
    }
  } else if (!scope.isArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Area-level reports are for area staff',
      data: { code: 'unit_out_of_scope' },
    })
  }

  const unitKey = form.unit_id ?? form.level
  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id', 'branch'],
      scope: eventScopeFilter(scope),
    })
    const existing = await listItems<{ id: string }>(event, scope, 'event_unit_reports', {
      filter: {
        _and: [
          { event: { _eq: id } },
          { day: { _eq: form.day } },
          { level: { _eq: form.level } },
          { unit_key: { _eq: unitKey } },
        ],
      },
      fields: ['id'],
      limit: 1,
    })
    const payload = {
      event: id,
      day: form.day,
      level: form.level,
      unit_id: form.unit_id ?? null,
      unit_key: unitKey,
      unit_label: form.unit_label,
      attendance: form.attendance,
      blessings: form.blessings,
      newcomers: form.newcomers,
      answers: form.answers ?? null,
      submitted_by: scope.session.user.id,
    }
    if (existing.data[0]) {
      // Update only grant-writable columns (event/day/level/unit are the
      // identity of the row and stay put on a resubmit).
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'event_unit_reports',
        String(existing.data[0].id),
        {
          unit_label: payload.unit_label,
          attendance: payload.attendance,
          blessings: payload.blessings,
          newcomers: payload.newcomers,
          answers: payload.answers,
          submitted_by: payload.submitted_by,
        },
      )
      if (form.level === 'department' && form.unit_id) {
        void (async () => {
          try {
            const token = await telegramBotServerToken(event)
            const ev = token
              ? await directusFetch<{ data: { title?: string | null } | null }>(
                  event,
                  `/items/events/${id}`,
                  { accessToken: token, query: { fields: 'title' } },
                )
                  .then((res) => res.data)
                  .catch(() => null)
              : null
            await notifyTelegramDepartmentLeaders(event, {
              departmentIds: [form.unit_id!],
              text: [
                `📊 Event report submitted for ${form.unit_label}`,
                `${ev?.title ?? 'Event'} — ${form.day}`,
                `Attendance: ${form.attendance} · Blessings: ${form.blessings} · Newcomers: ${form.newcomers}`,
                `Open: ${telegramPortalLink(event, `/events/${id}`)}`,
              ].join('\n'),
            })
          } catch {
            // best-effort
          }
        })().catch(() => undefined)
      }
      return { data: { ...updated, id: String(updated.id) } }
    }
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_unit_reports',
      payload,
    )
    if (form.level === 'department' && form.unit_id) {
      void (async () => {
        try {
          const token = await telegramBotServerToken(event)
          const ev = token
            ? await directusFetch<{ data: { title?: string | null } | null }>(
                event,
                `/items/events/${id}`,
                { accessToken: token, query: { fields: 'title' } },
              )
                .then((res) => res.data)
                .catch(() => null)
            : null
          await notifyTelegramDepartmentLeaders(event, {
            departmentIds: [form.unit_id!],
            text: [
              `📊 Event report submitted for ${form.unit_label}`,
              `${ev?.title ?? 'Event'} — ${form.day}`,
              `Attendance: ${form.attendance} · Blessings: ${form.blessings} · Newcomers: ${form.newcomers}`,
              `Open: ${telegramPortalLink(event, `/events/${id}`)}`,
            ].join('\n'),
          })
        } catch {
          // best-effort
        }
      })().catch(() => undefined)
    }
    return { data: { ...created, id: String(created.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'unit_report_store', '0174')
  }
})
