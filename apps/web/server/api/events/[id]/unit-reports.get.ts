import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
  zoneScopeFilter,
  mergeFilters,
} from '../../../utils/portal'

const FIELDS = [
  'id',
  'event',
  'day',
  'level',
  'unit_id',
  'unit_key',
  'unit_label',
  'attendance',
  'blessings',
  'newcomers',
  'answers',
  'submitted_by',
  'created_at',
  'updated_at',
]

/**
 * GET /api/events/:id/unit-reports?day=YYYY-MM-DD — per-day unit reports
 * (0174) for this event, scoped like the expense ledger. Without ?day=
 * all days return (newest day first is the client's sort concern).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  const day =
    typeof getQuery(event).day === 'string' ? String(getQuery(event).day) : undefined
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'day must be YYYY-MM-DD',
      data: { code: 'validation_error', fields: { day: 'Use YYYY-MM-DD' } },
    })
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id', 'branch'],
      scope: eventScopeFilter(scope),
    })
    const result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_unit_reports',
      {
        filter: mergeFilters(
          { event: { _eq: id } },
          day ? { day: { _eq: day } } : undefined,
          scope.isArea
            ? undefined
            : scope.zoneIds.length > 0
              ? zoneScopeFilter(scope)
              : scopeFilter(scope),
        ),
        fields: FIELDS,
        sort: 'day,level,unit_label',
        limit: -1,
      },
    )
    return {
      data: (result.data ?? []).map((row) => ({ ...row, id: String(row.id) })),
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    if ((error as { statusCode?: number })?.statusCode === 404) throw error
    throwStoreUnavailable(error, 'unit_report_store', '0174')
  }
})
