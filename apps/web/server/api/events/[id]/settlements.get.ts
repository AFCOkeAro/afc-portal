import type { EventSettlementRow } from '../../../../types/portal'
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

const SETTLEMENT_FIELDS = [
  'id',
  'event',
  'branch',
  'zone',
  'retired_to',
  'retired_to_label',
  'category_key',
  'amount',
  'currency',
  'retired_on',
  'reference',
  'notes',
  'transaction_by_name',
  'recorded_by',
  'created_at',
]

/**
 * GET /api/events/:id/settlements — scoped excess-retirement list (0169).
 * Same gate, predicate and amount restriction as the income ledger.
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

    const fields = visibleFields(scope, 'event_expenses', SETTLEMENT_FIELDS)
    const result = await listItems<EventSettlementRow>(
      event,
      scope,
      'event_settlements',
      {
        filter: mergeFilters(
          { event: { _eq: id }, voided_at: { _null: true } },
          scope.isArea
            ? undefined
            : scope.zoneIds.length > 0
              ? zoneScopeFilter(scope)
              : scopeFilter(scope),
        ),
        fields,
        sort: 'retired_on,created_at',
        limit: -1,
      },
    )

    const rows = stripHiddenMany(
      scope,
      'event_expenses',
      result.data as unknown as Record<string, unknown>[],
    ).map((row) => ({ ...row, id: String(row.id) }))
    await attachFinanceActorNames(event, rows)

    return { data: rows }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    if ((error as { statusCode?: number })?.statusCode === 404) throw error
    throwStoreUnavailable(error, 'settlement_store', '0169')
  }
})
