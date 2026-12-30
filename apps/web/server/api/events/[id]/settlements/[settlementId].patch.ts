import { settlementFormSchema } from '@afc/shared'
import { collaboratorHasArea } from '../../../../utils/event-access'
import {
  can,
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
} from '../../../../utils/portal'

const EDITABLE_KEYS = [
  'retired_to',
  'retired_to_label',
  'amount',
  'currency',
  'retired_on',
  'reference',
  'notes',
  'transaction_by_name',
] as const

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

function sumAmounts(rows: Array<Record<string, unknown>>): number {
  return rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
}

/**
 * PATCH /api/events/:id/settlements/:settlementId — correct an excess
 * retirement (Dec 2026): destination, destination label, amount, currency,
 * date, reference, notes and transaction person. The server re-checks the
 * edited amount against the excess waiting (income - expenses - other
 * settlements), excluding this row's previous amount.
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

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'budget')
  if (
    !can(scope, 'events', 'update') &&
    !can(scope, 'event_expenses', 'create') &&
    !can(scope, 'event_expenses', 'update') &&
    !collaboratorOk
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit programme finance on this event',
      data: { code: 'forbidden' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this settlement',
      data: { code: 'validation_error' },
    })
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const settlement = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'event_settlements',
      settlementId,
      {
        fields: [
          'id',
          'event',
          'retired_to',
          'retired_to_label',
          'amount',
          'currency',
          'retired_on',
          'reference',
          'notes',
          'transaction_by_name',
        ],
      },
    )
    if (String(settlement.event ?? '') !== id) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That settlement is not on this event',
      })
    }

    const merged: Record<string, unknown> = {
      retired_to: settlement.retired_to,
      retired_to_label: settlement.retired_to_label,
      amount: settlement.amount,
      currency: settlement.currency,
      retired_on: settlement.retired_on,
      reference: settlement.reference ?? '',
      notes: settlement.notes ?? '',
      transaction_by_name: settlement.transaction_by_name ?? '',
    }
    for (const key of EDITABLE_KEYS) {
      if (!hasOwn(body, key)) continue
      merged[key] = body[key] === null ? '' : body[key]
    }

    const parsed = settlementFormSchema.safeParse(merged)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data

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
        filter: predicate,
        fields: ['amount'],
        limit: -1,
      }),
      listItems<Record<string, unknown>>(event, scope, 'event_expenses', {
        filter: predicate,
        fields: ['amount'],
        limit: -1,
      }),
      listItems<Record<string, unknown>>(event, scope, 'event_settlements', {
        filter: predicate,
        fields: ['id', 'amount'],
        limit: -1,
      }),
    ])
    const otherSettlements = settlements.data.filter(
      (row) => String(row.id) !== settlementId,
    )
    const outstanding =
      sumAmounts(income.data) - sumAmounts(expenses.data) - sumAmounts(otherSettlements)
    if (Number(form.amount) > outstanding) {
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

    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_settlements',
      settlementId,
      {
        retired_to: form.retired_to,
        retired_to_label: form.retired_to_label,
        amount: form.amount,
        currency: form.currency,
        retired_on: form.retired_on,
        reference: form.reference ?? null,
        notes: form.notes ?? null,
        transaction_by_name: form.transaction_by_name ?? null,
        updated_at: new Date().toISOString(),
      },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'settlement_store', '0169')
  }
})
