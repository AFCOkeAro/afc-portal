import type { EventIncomeRow } from '../../../../types/portal'
import { attachFinanceActorNames } from '../../../utils/finance-actors'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  stripHiddenMany,
  throwStoreUnavailable,
  visibleFields,
  zoneScopeFilter,
} from '../../../utils/portal'

const INCOME_FIELDS = [
  'id',
  'event',
  'branch',
  'zone',
  'source',
  'source_other_label',
  'amount',
  'currency',
  'received_on',
  'reference',
  'notes',
  'transaction_by_name',
  'receipt',
  'recorded_by',
  'created_at',
]

/**
 * GET /api/events/:id/income — scoped income list (0169).
 *
 * Same gate and predicate as the expense ledger (event_expenses read,
 * branch/zone bounded), and the same amount/notes field restriction:
 * visibleFields/stripHiddenMany run against the event_expenses matrix
 * key, so non-finance roles see the rows without amounts, exactly as
 * on the expense side.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id', 'branch'],
      scope: eventScopeFilter(scope),
    })

    const result = await listItems<EventIncomeRow>(event, scope, 'event_income', {
      filter: mergeFilters(
        { event: { _eq: id }, voided_at: { _null: true } },
        scope.isArea
          ? undefined
          : scope.zoneIds.length > 0
            ? zoneScopeFilter(scope)
            : scopeFilter(scope),
      ),
      fields: visibleFields(scope, 'event_expenses', INCOME_FIELDS),
      sort: 'received_on,created_at',
      limit: -1,
    })

    const rows = stripHiddenMany(
      scope,
      'event_expenses',
      result.data as unknown as Record<string, unknown>[],
    ).map((row) => ({ ...row, id: String(row.id) }))
    await attachFinanceActorNames(event, rows)

    return { data: rows }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    // Deliberate scope 404s from findScopedItem above pass through; an
    // unreadable 0169 store names the migration instead of a bare 500.
    if ((error as { statusCode?: number })?.statusCode === 404) throw error
    throwStoreUnavailable(error, 'income_store', '0169')
  }
})
