import { expenseEditSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * PATCH /api/organiser/events/:id/expenses/:expenseId — correct any
 * operational expense field from the organiser workspace: category, other
 * label, amount, currency, funding source, spent date, notes, transaction
 * person and receipt. Budget area must be writable; event/branch/zone/
 * recorded_by stay write-once and fund allocations remain finance-managed.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const expenseId = String(getRouterParam(event, 'expenseId') ?? '')
  if (!id || !expenseId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and expense ids are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)

  const existingRes = await organiserFetch<{
    data: Array<Record<string, unknown>>
  }>(event, '/items/event_expenses', {
    query: {
      filter: {
        _and: [{ id: { _eq: expenseId } }, { event: { _eq: id } }],
      },
      fields:
        'id,event,category,category_other_label,amount,currency,funding_source,allocation_id,spent_on,receipt,notes,transaction_by_name',
      limit: 1,
    },
  }).catch(() => ({ data: [] }))
  const existing = existingRes.data?.[0]
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That expense is not on this event',
      data: { code: 'not_found' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  if (body.allocation_id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Fund allocations are managed by the finance team',
      data: { code: 'validation_error', fields: { allocation_id: 'Not available here' } },
    })
  }
  const parsed = expenseEditSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)

  const patch: Record<string, unknown> = {}
  if (hasOwn(body, 'receipt')) patch.receipt = parsed.data.receipt ?? null
  if (hasOwn(body, 'category')) {
    const category = parsed.data.category
    if (!category) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose an expense group',
        data: {
          code: 'validation_error',
          fields: { category: 'Choose an expense group' },
        },
      })
    }
    const kinds = await organiserFetch<{
      data: Array<{ key: string; active: boolean }>
    }>(event, '/items/expense_categories', {
      query: {
        filter: { key: { _eq: category } },
        fields: 'key,active',
        limit: 1,
      },
    }).catch(() => ({ data: [] as Array<{ key: string; active: boolean }> }))
    const kind = kinds.data[0]
    if (!kind || kind.active !== true) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Pick an active expense group',
        data: {
          code: 'validation_error',
          fields: { category: 'Pick a listed category' },
        },
      })
    }
    patch.category = category
    patch.category_other_label =
      category === 'other' ? (parsed.data.category_other_label ?? null) : null
  }
  if (hasOwn(body, 'amount')) patch.amount = parsed.data.amount
  if (hasOwn(body, 'currency')) patch.currency = parsed.data.currency
  if (hasOwn(body, 'funding_source')) {
    patch.funding_source = parsed.data.funding_source
  }
  if (hasOwn(body, 'spent_on')) patch.spent_on = parsed.data.spent_on
  if (hasOwn(body, 'notes')) patch.notes = parsed.data.notes ?? null
  if (hasOwn(body, 'transaction_by_name')) {
    patch.transaction_by_name = parsed.data.transaction_by_name ?? null
  }

  const existingAllocation = existing.allocation_id
    ? String(existing.allocation_id)
    : null
  if (existingAllocation && hasOwn(body, 'amount')) {
    const [allocationRes, drawnRes] = await Promise.all([
      organiserFetch<{ data: Array<{ id: string; amount?: string | number }> }>(
        event,
        '/items/event_fund_allocations',
        {
          query: {
            filter: { id: { _eq: existingAllocation } },
            fields: 'id,amount',
            limit: 1,
          },
        },
      ).catch(() => ({ data: [] })),
      organiserFetch<{ data: Array<{ id: string; amount?: string | number }> }>(
        event,
        '/items/event_expenses',
        {
          query: {
            filter: { allocation_id: { _eq: existingAllocation } },
            fields: 'id,amount',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] })),
    ])
    const allocation = allocationRes.data?.[0]
    if (allocation) {
      const alreadyDrawn = (drawnRes.data ?? []).reduce((sum, row) => {
        if (String(row.id) === expenseId) return sum
        return sum + Number(row.amount ?? 0)
      }, 0)
      const remaining = Number(allocation.amount ?? 0) - alreadyDrawn
      const nextAmount = Number(parsed.data.amount ?? 0)
      if (nextAmount > remaining) {
        throw createError({
          statusCode: 422,
          statusMessage: 'That spend is more than the allocation has left',
          data: {
            code: 'allocation_exceeded',
            fields: {
              amount:
                remaining > 0
                  ? `Only ${remaining.toFixed(2)} is left on this allocation`
                  : 'This allocation is fully drawn — ask the finance team to release more funds',
            },
          },
        })
      }
    }
  }

  if (Object.keys(patch).length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update on this expense',
      data: { code: 'validation_error' },
    })
  }

  const updated = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_expenses/${expenseId}`,
    { method: 'PATCH', body: patch },
  )
  return { data: { ...updated.data, id: String(updated.data?.id ?? expenseId) } }
})
