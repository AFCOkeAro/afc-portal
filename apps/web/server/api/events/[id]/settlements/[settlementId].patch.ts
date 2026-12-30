import { settlementFormSchema } from '@afc/shared'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  zoneScopeFilter,
  type PortalScope,
} from '../../../../utils/portal'
import { hasOwn, mergeEditableRow } from '../../../../utils/finance-actors'
import {
  requireActiveCategory,
  requireFinanceEditor,
} from '../../../../utils/event-access'

type FinanceEvent = Parameters<typeof findScopedItem>[0]

const EDITABLE_KEYS = [
  'retired_to',
  'retired_to_label',
  'category_key',
  'amount',
  'currency',
  'retired_on',
  'reference',
  'notes',
  'transaction_by_name',
] as const
const BLANK_FIELDS = ['reference', 'notes', 'transaction_by_name']

function sumAmounts(rows: Array<Record<string, unknown>>): number {
  return rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
}

function settlementPayload(form: Record<string, unknown>): Record<string, unknown> {
  return {
    retired_to: form.retired_to,
    retired_to_label: form.retired_to_label,
    category_key: form.category_key ?? null,
    amount: form.amount,
    currency: form.currency,
    retired_on: form.retired_on,
    reference: form.reference ?? null,
    notes: form.notes ?? null,
    transaction_by_name: form.transaction_by_name ?? null,
    updated_at: new Date().toISOString(),
  }
}

async function loadSettlementForEdit(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  settlementId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const settlement = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_settlements',
    settlementId,
    { fields: ['id', 'event', 'voided_at', ...EDITABLE_KEYS] },
  )
  if (String(settlement.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That settlement is not on this event',
    })
  }
  if (settlement.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That retirement has been deleted',
      data: { code: 'settlement_voided' },
    })
  }
  return settlement
}

async function settlementCapacity(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  settlementId: string,
): Promise<number> {
  const predicate = mergeFilters(
    { event: { _eq: id } },
    scope.isArea
      ? undefined
      : scope.zoneIds.length > 0
        ? zoneScopeFilter(scope)
        : scopeFilter(scope),
  )
  const [income, expenses, settlements] = await Promise.all([
    listItems<Record<string, unknown>>(event, scope, 'event_income', {
      filter: mergeFilters(predicate, { voided_at: { _null: true } }),
      fields: ['amount'],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'event_expenses', {
      filter: predicate,
      fields: ['amount'],
      limit: -1,
    }),
    listItems<Record<string, unknown>>(event, scope, 'event_settlements', {
      filter: mergeFilters(predicate, { voided_at: { _null: true } }),
      fields: ['id', 'amount'],
      limit: -1,
    }),
  ])
  const others = settlements.data.filter((row) => String(row.id) !== settlementId)
  return sumAmounts(income.data) - sumAmounts(expenses.data) - sumAmounts(others)
}

function assertWithinExcess(amount: number, outstanding: number): void {
  if (amount <= outstanding) return
  throw createError({
    statusCode: 422,
    statusMessage: 'That amount is more than the excess waiting to be retired',
    data: {
      code: 'settlement_exceeds_excess',
      fields: {
        amount:
          outstanding > 0
            ? `Only ${outstanding.toFixed(2)} is waiting to be retired`
            : 'There is no excess to retire yet — income must exceed spend first',
      },
    },
  })
}

async function assertSettlementFitsExcess(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  settlementId: string,
  amount: number,
): Promise<void> {
  const outstanding = await settlementCapacity(event, scope, id, settlementId)
  assertWithinExcess(amount, outstanding)
}

/**
 * PATCH /api/events/:id/settlements/:settlementId — correct an excess
 * retirement. The edited amount is re-checked against income - expenses -
 * other settlements (excluding this row's previous amount).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const settlementId = getRouterParam(event, 'settlementId')
  if (!id || !settlementId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and settlement ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot edit programme finance on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this settlement',
      data: { code: 'validation_error' },
    })
  }
  try {
    const settlement = await loadSettlementForEdit(event, scope, id, settlementId)
    const merged = mergeEditableRow(settlement, body, EDITABLE_KEYS, BLANK_FIELDS)
    const parsed = settlementFormSchema.safeParse(merged)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    if (form.category_key) {
      await requireActiveCategory(event, scope, form.category_key, 'category_key')
    }
    await assertSettlementFitsExcess(event, scope, id, settlementId, Number(form.amount))
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_settlements',
      settlementId,
      settlementPayload(form),
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'settlement_store', '0169')
  }
})
