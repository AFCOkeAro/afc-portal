import {
  departmentScopeFilter,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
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
        ),
        fields: FIELDS,
        sort: 'day,level,unit_label',
        limit: -1,
      },
    )
    const rows = result.data ?? []
    let visible = rows
    if (!scope.isArea) {
      let allowedDepartments = new Set<string>()
      try {
        const depts = await listItems<{ id: string }>(event, scope, 'departments', {
          filter: departmentScopeFilter(scope),
          fields: ['id'],
          limit: -1,
        })
        allowedDepartments = new Set(depts.data.map((row) => String(row.id)))
      } catch {
        allowedDepartments = new Set()
      }
      visible = rows.filter((row) => {
        const level = String(row.level)
        const unitId = row.unit_id ? String(row.unit_id) : ''
        if (level === 'branch') return scope.branchIds.includes(unitId)
        if (level === 'zone') return scope.zoneIds.includes(unitId)
        if (level === 'department') return allowedDepartments.has(unitId)
        return false
      })
    }
    return {
      data: visible.map((row) => ({ ...row, id: String(row.id) })),
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    if ((error as { statusCode?: number })?.statusCode === 404) throw error
    throwStoreUnavailable(error, 'unit_report_store', '0174')
  }
})
