import { outreachWeekStartKey, outreachWeeklyReportSchema } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'

/** POST /api/outreach-weekly-reports — create/upsert a secretary weekly report. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'outreach_weekly_reports', 'create')
  const parsed = outreachWeeklyReportSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const weekStart = outreachWeekStartKey(form.week_start)
  if (!weekStart) {
    throw createError({ statusCode: 400, statusMessage: 'Choose a valid week' })
  }
  try {
    const location = await findScopedItem<{
      id: string
      name: string
      branch?: string | null
      zone?: string | null
    }>(event, scope, 'outreach_locations', form.location, {
      fields: ['id', 'name', 'branch', 'zone'],
      scope: mergeFilters({ id: { _eq: form.location } }, scopeFilter(scope, 'branch')),
    }).catch(async () => {
      // Area-wide/outreach locations with no branch might still be readable
      // directly; fail closed with a clear error when not.
      throw createError({
        statusCode: 404,
        statusMessage: 'That outreach school is not in your scope',
        data: { code: 'outreach_location_not_found' },
      })
    })
    const branch = location.branch ? String(location.branch) : null
    const zone = location.zone ? String(location.zone) : null
    const existing = await listItems<{ id: string }>(
      event,
      scope,
      'outreach_weekly_reports',
      {
        filter: mergeFilters(
          { location: { _eq: form.location } },
          { week_start: { _eq: weekStart } },
          form.secretary_person
            ? { secretary_person: { _eq: form.secretary_person } }
            : { secretary_person: { _null: true } },
          scopeFilter(scope),
        ),
        fields: ['id'],
        limit: 1,
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    const now = new Date().toISOString()
    const body = {
      location: form.location,
      branch,
      zone,
      secretary_person: form.secretary_person ?? null,
      ...(form.secretary_name !== undefined
        ? { secretary_name: form.secretary_name?.trim() || null }
        : {}),
      week_start: weekStart,
      visited: form.visited,
      nothing_to_report: form.nothing_to_report,
      challenges: form.challenges?.trim() || null,
      victories: form.victories?.trim() || null,
      notes: form.notes?.trim() || null,
      updated_at: now,
    }
    if (existing.data[0]) {
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'outreach_weekly_reports',
        String(existing.data[0].id),
        body,
      )
      return { data: updated }
    }
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'outreach_weekly_reports',
      {
        ...body,
        submitted_by: scope.session.user.id,
        created_at: now,
      },
    )
    return { data: created }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'outreach_weekly_report_store', '0291')
  }
})
