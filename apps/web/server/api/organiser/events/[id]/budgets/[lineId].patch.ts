import { budgetFormSchema, toBudgetPayload } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'
import { hasOwn } from '../../../../../utils/finance-actors'

type FinanceEvent = Parameters<typeof organiserFetch>[0]

function revisionInput(
  body: Record<string, unknown>,
  mine: Record<string, unknown>,
): Record<string, unknown> {
  const notes = hasOwn(body, 'notes')
    ? body.notes === null
      ? undefined
      : body.notes
    : (mine.notes ?? undefined)
  return {
    category_key: hasOwn(body, 'category_key')
      ? body.category_key
      : String(mine.category_key),
    amount: hasOwn(body, 'amount') ? body.amount : mine.amount,
    notes,
  }
}

async function fetchBudgetLines(
  event: FinanceEvent,
  id: string,
): Promise<Array<Record<string, unknown>>> {
  const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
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
  return res.data ?? []
}

function requireLatestLine(
  lines: Array<Record<string, unknown>>,
  lineId: string,
): Record<string, unknown> {
  const mine = lines.find((row) => String(row.id) === lineId)
  if (!mine) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That budget line is not on this event',
      data: { code: 'not_found' },
    })
  }
  const latest = lines.find(
    (row) => String(row.category_key) === String(mine.category_key),
  )
  if (!latest || String(latest.id) !== lineId) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only the latest budget line for a category can be edited',
      data: { code: 'budget_line_superseded' },
    })
  }
  return mine
}

async function requireOrganiserCategory(
  event: FinanceEvent,
  categoryKey: string,
): Promise<void> {
  const res = await organiserFetch<{ data: Array<{ key: string; active: boolean }> }>(
    event,
    '/items/expense_categories',
    {
      query: {
        filter: { key: { _eq: categoryKey } },
        fields: 'key,active',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] as Array<{ key: string; active: boolean }> }))
  if (res.data?.[0]?.active === true) return
  throw createError({
    statusCode: 400,
    statusMessage: 'Pick an active budget category',
    data: {
      code: 'validation_error',
      fields: { category_key: 'Pick a listed, active category' },
    },
  })
}

function assertCategoryChanged(
  lines: Array<Record<string, unknown>>,
  mine: Record<string, unknown>,
  categoryKey: string,
): boolean {
  const changed = categoryKey !== String(mine.category_key)
  if (changed && lines.some((row) => String(row.category_key) === categoryKey)) {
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
  return changed
}

/**
 * PATCH /api/organiser/events/:id/budgets/:lineId — revise a budget line.
 * Budgets stay append-only: the edit writes a new revision row and a
 * category change removes the superseded old-category line. Only the latest
 * line per category can be edited; budget area must be writable.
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
  const lines = await fetchBudgetLines(event, id)
  const mine = requireLatestLine(lines, lineId)
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = budgetFormSchema.safeParse(revisionInput(body, mine))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  await requireOrganiserCategory(event, form.category_key)
  const categoryChanged = assertCategoryChanged(lines, mine, form.category_key)
  const created = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_budgets',
    {
      method: 'POST',
      body: toBudgetPayload(form, { event: id, recordedBy: access.context.userId }),
    },
  )
  if (categoryChanged) {
    await organiserFetch(event, `/items/event_budgets/${lineId}`, { method: 'DELETE' })
  }
  return { data: { ...created.data, id: String(created.data.id) } }
})
