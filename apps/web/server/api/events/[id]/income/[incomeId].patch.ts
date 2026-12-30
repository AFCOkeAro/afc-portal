import { incomeFormSchema } from '@afc/shared'
import { collaboratorHasArea } from '../../../../utils/event-access'
import {
  can,
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

const EDITABLE_KEYS = [
  'source',
  'source_other_label',
  'amount',
  'currency',
  'received_on',
  'reference',
  'notes',
  'transaction_by_name',
] as const

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * PATCH /api/events/:id/income/:incomeId — correct an income receipt
 * (Dec 2026): source, other label, amount, currency, received date,
 * reference, notes and transaction person. Event/branch/zone/recorded_by
 * remain write-once and the source/label pairing is re-validated on the
 * merged row.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const incomeId = getRouterParam(event, 'incomeId')
  if (!id || !incomeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and income ids are required',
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
      statusMessage: 'Nothing to update on this income record',
      data: { code: 'validation_error' },
    })
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
    })
    const income = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'event_income',
      incomeId,
      {
        fields: [
          'id',
          'event',
          'source',
          'source_other_label',
          'amount',
          'currency',
          'received_on',
          'reference',
          'notes',
          'transaction_by_name',
        ],
      },
    )
    if (String(income.event ?? '') !== id) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That income record is not on this event',
      })
    }

    const merged: Record<string, unknown> = {
      source: income.source,
      source_other_label: income.source_other_label ?? '',
      amount: income.amount,
      currency: income.currency,
      received_on: income.received_on,
      reference: income.reference ?? '',
      notes: income.notes ?? '',
      transaction_by_name: income.transaction_by_name ?? '',
    }
    for (const key of EDITABLE_KEYS) {
      if (!hasOwn(body, key)) continue
      merged[key] = body[key] === null ? '' : body[key]
    }
    if (
      hasOwn(body, 'source') &&
      body.source !== 'other' &&
      !hasOwn(body, 'source_other_label')
    ) {
      merged.source_other_label = ''
    }

    const parsed = incomeFormSchema.safeParse(merged)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data

    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_income',
      incomeId,
      {
        source: form.source,
        source_other_label: form.source_other_label ?? null,
        amount: form.amount,
        currency: form.currency,
        received_on: form.received_on,
        reference: form.reference ?? null,
        notes: form.notes ?? null,
        transaction_by_name: form.transaction_by_name ?? null,
        updated_at: new Date().toISOString(),
      },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'income_store', '0169')
  }
})
