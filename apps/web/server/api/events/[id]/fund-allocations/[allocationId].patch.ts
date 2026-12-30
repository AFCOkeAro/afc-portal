import { allocationFormSchema } from '@afc/shared'
import { collaboratorHasArea } from '../../../../utils/event-access'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'

const EDITABLE_KEYS = [
  'holder_person',
  'holder_label',
  'amount',
  'currency',
  'purpose',
  'allocated_on',
  'attachment_id',
  'reference',
  'notes',
  'transaction_by_name',
] as const

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * PATCH /api/events/:id/fund-allocations/:allocationId — correct a release
 * of funds to a team leader (Dec 2026): holder, amount, currency, purpose,
 * date, evidence attachment, reference, notes and transaction person. The
 * new amount cannot fall below what expenses have already drawn against it.
 * (Room-allocation PATCH lives at /api/events/:id/allocations/:id, so this
 * finance ledger has its own path.)
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const allocationId = getRouterParam(event, 'allocationId')
  if (!id || !allocationId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and allocation ids are required',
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
      statusMessage: 'Your role cannot edit released programme funds on this event',
      data: { code: 'forbidden' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (!EDITABLE_KEYS.some((key) => hasOwn(body, key))) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this allocation',
      data: { code: 'validation_error' },
    })
  }

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const allocation = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'event_fund_allocations',
      allocationId,
      {
        fields: [
          'id',
          'event',
          'holder_person',
          'holder_label',
          'amount',
          'currency',
          'purpose',
          'allocated_on',
          'attachment_id',
          'reference',
          'notes',
          'transaction_by_name',
        ],
      },
    )
    if (String(allocation.event ?? '') !== id) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That allocation is not on this event',
      })
    }

    const merged: Record<string, unknown> = {
      holder_person: allocation.holder_person ?? null,
      holder_label: allocation.holder_label,
      amount: allocation.amount,
      currency: allocation.currency,
      purpose: allocation.purpose,
      allocated_on: allocation.allocated_on,
      attachment_id: allocation.attachment_id ?? null,
      reference: allocation.reference ?? '',
      notes: allocation.notes ?? '',
      transaction_by_name: allocation.transaction_by_name ?? '',
    }
    for (const key of EDITABLE_KEYS) {
      if (!hasOwn(body, key)) continue
      const value = body[key]
      if (key === 'holder_person' || key === 'attachment_id') {
        merged[key] = value === '' ? null : value
      } else if (
        key === 'reference' ||
        key === 'notes' ||
        key === 'transaction_by_name'
      ) {
        merged[key] = value === null ? '' : value
      } else {
        merged[key] = value
      }
    }

    const parsed = allocationFormSchema.safeParse(merged)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data

    const drawn = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_expenses',
      {
        filter: { allocation_id: { _eq: allocationId } },
        fields: ['amount'],
        limit: -1,
      },
    )
    const alreadyDrawn = drawn.data.reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
    if (Number(form.amount) < alreadyDrawn) {
      throw createError({
        statusCode: 422,
        statusMessage:
          'That amount is below what has already been spent from this release',
        data: {
          code: 'allocation_below_drawn',
          fields: {
            amount: `${alreadyDrawn.toFixed(2)} has already been spent from this release`,
          },
        },
      })
    }

    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_fund_allocations',
      allocationId,
      {
        holder_person: form.holder_person ?? null,
        holder_label: form.holder_label,
        amount: form.amount,
        currency: form.currency,
        purpose: form.purpose,
        allocated_on: form.allocated_on,
        attachment_id: form.attachment_id ?? null,
        reference: form.reference ?? null,
        notes: form.notes ?? null,
        transaction_by_name: form.transaction_by_name ?? null,
        updated_at: new Date().toISOString(),
      },
    )
    return { data: { ...updated, id: String(updated.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'allocation_store', '0170')
  }
})
