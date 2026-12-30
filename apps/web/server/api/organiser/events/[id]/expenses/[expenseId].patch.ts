import { expenseEditSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'
import { hasOwn } from '../../../../../utils/finance-actors'

type FinanceEvent = Parameters<typeof organiserFetch>[0]

async function loadOrganiserExpense(
  event: FinanceEvent,
  id: string,
  expenseId: string,
): Promise<Record<string, unknown>> {
  const existingRes = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_expenses',
    {
      query: {
        filter: { _and: [{ id: { _eq: expenseId } }, { event: { _eq: id } }] },
        fields:
          'id,event,category,category_other_label,amount,currency,funding_source,allocation_id,spent_on,receipt,notes,transaction_by_name',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  const existing = existingRes.data?.[0]
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That expense is not on this event',
      data: { code: 'not_found' },
    })
  }
  return existing
}

async function requireOrganiserCategory(
  event: FinanceEvent,
  category: string,
): Promise<void> {
  const kinds = await organiserFetch<{ data: Array<{ key: string; active: boolean }> }>(
    event,
    '/items/expense_categories',
    {
      query: {
        filter: { key: { _eq: category } },
        fields: 'key,active',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ key: string; active: boolean }> }))
  const kind = kinds.data[0]
  if (kind?.active === true) return
  throw createError({
    statusCode: 400,
    statusMessage: 'Pick an active expense group',
    data: {
      code: 'validation_error',
      fields: { category: 'Pick a listed category' },
    },
  })
}

async function applyOrganiserCategory(
  event: FinanceEvent,
  body: Record<string, unknown>,
  parsed: { data: Record<string, unknown> },
  patch: Record<string, unknown>,
): Promise<void> {
  if (!hasOwn(body, 'category')) return
  const category = String(parsed.data.category ?? '')
  if (!category) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose an expense group',
      data: { code: 'validation_error', fields: { category: 'Choose an expense group' } },
    })
  }
  await requireOrganiserCategory(event, category)
  patch.category = category
  patch.category_other_label =
    category === 'other' ? (parsed.data.category_other_label ?? null) : null
}

function applyOrganiserScalarPatch(
  body: Record<string, unknown>,
  parsed: { data: Record<string, unknown> },
  patch: Record<string, unknown>,
): void {
  if (hasOwn(body, 'receipt')) patch.receipt = parsed.data.receipt ?? null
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
}

async function fetchOrganiserAllocation(
  event: FinanceEvent,
  allocationId: string,
): Promise<{ amount?: string | number } | undefined> {
  const res = await organiserFetch<{
    data: Array<{ id: string; amount?: string | number }>
  }>(event, '/items/event_fund_allocations', {
    query: { filter: { id: { _eq: allocationId } }, fields: 'id,amount', limit: 1 },
  }).catch(() => ({ data: [] }))
  return res.data?.[0]
}

async function fetchOrganiserDrawnExpenses(
  event: FinanceEvent,
  allocationId: string,
): Promise<Array<{ id: string; amount?: string | number }>> {
  const res = await organiserFetch<{
    data: Array<{ id: string; amount?: string | number }>
  }>(event, '/items/event_expenses', {
    query: {
      filter: { allocation_id: { _eq: allocationId } },
      fields: 'id,amount',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  return res.data ?? []
}

async function assertOrganiserAllocationFits(
  event: FinanceEvent,
  existing: Record<string, unknown>,
  expenseId: string,
  nextAmount: number,
): Promise<void> {
  const allocationId = existing.allocation_id ? String(existing.allocation_id) : ''
  if (!allocationId) return
  const [allocation, drawn] = await Promise.all([
    fetchOrganiserAllocation(event, allocationId),
    fetchOrganiserDrawnExpenses(event, allocationId),
  ])
  if (!allocation) return
  const alreadyDrawn = drawn.reduce((sum, row) => {
    if (String(row.id) === expenseId) return sum
    return sum + Number(row.amount ?? 0)
  }, 0)
  const remaining = Number(allocation.amount ?? 0) - alreadyDrawn
  if (nextAmount <= remaining) return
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

/**
 * PATCH /api/organiser/events/:id/expenses/:expenseId — correct any
 * operational expense field from the organiser workspace. Budget area must
 * be writable; audit columns stay write-once and fund allocations remain
 * finance-managed.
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
  const existing = await loadOrganiserExpense(event, id, expenseId)
  const patch: Record<string, unknown> = {}
  await applyOrganiserCategory(event, body, parsed, patch)
  applyOrganiserScalarPatch(body, parsed, patch)
  if (hasOwn(body, 'amount') && existing.allocation_id) {
    await assertOrganiserAllocationFits(
      event,
      existing,
      expenseId,
      Number(parsed.data.amount ?? 0),
    )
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
