import type { EventAllocationRow } from '../../../../types/portal'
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

const ALLOCATION_FIELDS = [
  'id',
  'event',
  'branch',
  'zone',
  'holder_person',
  'holder_label',
  'attachment_id',
  'amount',
  'currency',
  'purpose',
  'allocated_on',
  'reference',
  'notes',
  'transaction_by_name',
  'recorded_by',
  'created_at',
]

/**
 * GET /api/events/:id/allocations — scoped fund-allocation list (0170).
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

    const result = await listItems<EventAllocationRow>(
      event,
      scope,
      'event_fund_allocations',
      {
        filter: mergeFilters(
          { event: { _eq: id } },
          scope.isArea
            ? undefined
            : scope.zoneIds.length > 0
              ? zoneScopeFilter(scope)
              : scopeFilter(scope),
        ),
        fields: visibleFields(scope, 'event_expenses', ALLOCATION_FIELDS),
        sort: 'allocated_on,created_at',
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
    throwStoreUnavailable(error, 'allocation_store', '0170')
  }
})
