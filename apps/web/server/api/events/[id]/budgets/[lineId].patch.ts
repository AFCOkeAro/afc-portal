import { budgetFormSchema, toBudgetPayload } from '@afc/shared'
import {
  createItem,
  deleteItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  type PortalScope,
} from '../../../../utils/portal'
import { hasOwn } from '../../../../utils/finance-actors'
import {
  requireActiveCategory,
  requireBudgetEditor,
} from '../../../../utils/event-access'

type FinanceEvent = Parameters<typeof findScopedItem>[0]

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

function assertCategoryFree(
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

async function loadBudgetContext(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  lineId: string,
): Promise<{ lines: Array<Record<string, unknown>>; mine: Record<string, unknown> }> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const lines = await listItems<Record<string, unknown>>(event, scope, 'event_budgets', {
    filter: { event: { _eq: id } },
    fields: ['id', 'category_key', 'amount', 'notes', 'created_at'],
    sort: '-created_at',
    limit: -1,
  })
  const rows = lines.data
  const mine = rows.find((row) => String(row.id) === lineId)
  if (!mine) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That budget line is not on this event',
      data: { code: 'not_found' },
    })
  }
  const latest = rows.find(
    (row) => String(row.category_key) === String(mine.category_key),
  )
  if (!latest || String(latest.id) !== lineId) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only the latest budget line for a category can be edited',
      data: { code: 'budget_line_superseded' },
    })
  }
  return { lines: rows, mine }
}

/**
 * PATCH /api/events/:id/budgets/:lineId — revise a planned budget line.
 * Budgets stay append-only: the correction writes a new revision row and a
 * category change removes the superseded old-category line. Only the latest
 * line for a category can be edited.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const lineId = getRouterParam(event, 'lineId')
  if (!id || !lineId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and budget line are required',
    })
  }
  await requireBudgetEditor(
    event,
    scope,
    id,
    'Your role cannot change budgets on this event',
  )
  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>

  try {
    const { lines, mine } = await loadBudgetContext(event, scope, id, lineId)
    const parsed = budgetFormSchema.safeParse(revisionInput(body, mine))
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    await requireActiveCategory(event, scope, form.category_key, 'category_key')
    const categoryChanged = assertCategoryFree(lines, mine, form.category_key)
    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_budgets',
      toBudgetPayload(form, { event: id, recordedBy: scope.session.user.id }),
    )
    if (categoryChanged) {
      await deleteItem(event, scope, 'event_budgets', lineId)
    }
    return { data: { ...created, id: String(created.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'budget_store', '0045')
  }
})
