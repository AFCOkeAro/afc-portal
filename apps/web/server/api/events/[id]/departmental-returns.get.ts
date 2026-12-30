import type { DepartmentalReturnRow } from '../../../../types/portal'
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
  type PortalScope,
} from '../../../utils/portal'

const RETURN_FIELDS = [
  'id',
  'event',
  'branch',
  'zone',
  'department_label',
  'category_key',
  'amount',
  'currency',
  'returned_on',
  'reference',
  'notes',
  'transaction_by_name',
  'receipt',
  'recorded_by',
  'created_at',
]

function returnScopeFilter(scope: PortalScope) {
  if (scope.isArea) return undefined
  return scope.zoneIds.length > 0 ? zoneScopeFilter(scope) : scopeFilter(scope)
}

function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

function amountValue(value: unknown): string | number | null {
  if (typeof value === 'number') return value
  return textOrNull(value)
}

function toReturnRow(row: Record<string, unknown>): DepartmentalReturnRow {
  return {
    id: String(row.id ?? ''),
    event: String(row.event ?? ''),
    branch: textOrNull(row.branch),
    zone: textOrNull(row.zone),
    department_label: String(row.department_label ?? ''),
    category_key: String(row.category_key ?? ''),
    amount: amountValue(row.amount),
    currency: String(row.currency ?? ''),
    returned_on: String(row.returned_on ?? ''),
    reference: textOrNull(row.reference),
    notes: textOrNull(row.notes),
    transaction_by_name: textOrNull(row.transaction_by_name),
    receipt: textOrNull(row.receipt),
    recorded_by: textOrNull(row.recorded_by),
    recorded_by_name: textOrNull(row.recorded_by_name),
    created_at: textOrNull(row.created_at) ?? undefined,
  }
}

async function fetchDepartmentalReturns(
  event: Parameters<typeof listItems>[0],
  scope: PortalScope,
  id: string,
): Promise<DepartmentalReturnRow[]> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id', 'branch'],
    scope: eventScopeFilter(scope),
  })
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'event_departmental_returns',
    {
      filter: mergeFilters(
        { event: { _eq: id }, voided_at: { _null: true } },
        returnScopeFilter(scope),
      ),
      fields: visibleFields(scope, 'event_expenses', RETURN_FIELDS),
      sort: 'returned_on,created_at',
      limit: -1,
    },
  )
  const rows = stripHiddenMany(scope, 'event_expenses', result.data)
  await attachFinanceActorNames(event, rows)
  return rows.map(toReturnRow)
}

async function listDepartmentalReturns(
  event: Parameters<typeof getPortalScope>[0],
  id: string,
): Promise<DepartmentalReturnRow[]> {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')
  return fetchDepartmentalReturns(event, scope, id)
}

/** GET /api/events/:id/departmental-returns — scoped departmental returns. */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  try {
    return { data: await listDepartmentalReturns(event, id) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'departmental_return_store', '0301')
  }
})
