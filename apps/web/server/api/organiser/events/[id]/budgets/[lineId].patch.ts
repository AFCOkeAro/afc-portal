import { budgetFormSchema, toBudgetPayload } from '@afc/shared'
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
 * PATCH /api/organiser/events/:id/budgets/:lineId — revise a budget line
 * (Dec 2026). Budgets stay append-only: the edit writes a new revision row
 * and a category change removes the superseded old-category line. Only the
 * latest line per category can be edited; budget area must be writable.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const lineId = String(getRouterParam(event, 'lineId') ?? '')
  if (!id || !lineId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and budget line are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)

  const lines = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_budgets',
    {
      query: {
        filter: { event: { _eq: id } },
        fields: 'id,category_key,amount,notes,created_at',
        sort: '-created_at',
        limit: -1,
      },
    },
  )
  const mine = (lines.data ?? []).find((row) => String(row.id) === lineId)
  if (!mine) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That budget line is not on this event',
      data: { code: 'not_found' },
    })
  }
  const latestForCategory = (lines.data ?? []).find(
    (row) => String(row.category_key) === String(mine.category_key),
  )
  if (!latestForCategory || String(latestForCategory.id) !== lineId) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only the latest budget line for a category can be edited',
      data: { code: 'budget_line_superseded' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = budgetFormSchema.safeParse({
    category_key: hasOwn(body, 'category_key')
      ? body.category_key
      : String(mine.category_key),
    amount: hasOwn(body, 'amount') ? body.amount : mine.amount,
    notes: hasOwn(body, 'notes')
      ? body.notes === null
        ? undefined
        : body.notes
      : (mine.notes ?? undefined),
  })
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data

  const categories = await organiserFetch<{
    data: Array<{ key: string; active: boolean }>
  }>(event, '/items/expense_categories', {
    query: {
      filter: { key: { _eq: form.category_key } },
      fields: 'key,active',
      limit: 1,
    },
  }).catch(() => ({ data: [] as Array<{ key: string; active: boolean }> }))
  const category = categories.data?.[0]
  if (!category || category.active !== true) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Pick an active budget category',
      data: {
        code: 'validation_error',
        fields: { category_key: 'Pick a listed, active category' },
      },
    })
  }

  const categoryChanged = form.category_key !== String(mine.category_key)
  if (categoryChanged) {
    const target = (lines.data ?? []).find(
      (row) => String(row.category_key) === form.category_key,
    )
    if (target) {
      throw createError({
        statusCode: 409,
        statusMessage: 'That category already has a budget line on this event',
        data: {
          code: 'budget_category_conflict',
          fields: {
            category_key: 'That category already has a budget line — edit it instead',
          },
        },
      })
    }
  }

  const created = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_budgets',
    {
      method: 'POST',
      body: {
        ...toBudgetPayload(form, {
          event: id,
          recordedBy: access.context.userId,
        }),
      },
    },
  )
  if (categoryChanged) {
    await organiserFetch(event, `/items/event_budgets/${lineId}`, {
      method: 'DELETE',
    })
  }
  return { data: { ...created.data, id: String(created.data.id) } }
})
