import { expenseEditSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'

/**
 * PATCH /api/organiser/events/:id/expenses/:expenseId — move an expense to
 * another group (category) and/or correct the transaction person's name.
 * Budget area must be writable; amount/date/audit columns stay immutable.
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

  const existing = await organiserFetch<{
    data: Array<Record<string, unknown>>
  }>(event, '/items/event_expenses', {
    query: {
      filter: {
        _and: [{ id: { _eq: expenseId } }, { event: { _eq: id } }],
      },
      fields: 'id,event,category,transaction_by_name',
      limit: 1,
    },
  }).catch(() => ({ data: [] }))
  if (!existing.data?.[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That expense is not on this event',
      data: { code: 'not_found' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = expenseEditSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)

  const patch: Record<string, unknown> = {}
  if (Object.prototype.hasOwnProperty.call(body, 'category')) {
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
  if (Object.prototype.hasOwnProperty.call(body, 'transaction_by_name')) {
    patch.transaction_by_name = parsed.data.transaction_by_name ?? null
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
