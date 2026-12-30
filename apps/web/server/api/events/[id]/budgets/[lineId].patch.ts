import { budgetFormSchema, toBudgetPayload } from '@afc/shared'
import { collaboratorHasArea } from '../../../../utils/event-access'
import {
  can,
  createItem,
  deleteItem,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../utils/portal'

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key)
}

/**
 * PATCH /api/events/:id/budgets/:lineId — revise a planned budget line
 * (Dec 2026). Budgets stay append-only: the correction is written as a new
 * row (the GET resolves the latest per category), and changing category
 * removes the superseded old-category line after the replacement exists.
 * Only the latest line for a category can be edited.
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

  const collaboratorOk = await collaboratorHasArea(event, scope, id, 'budget')
  if (
    !can(scope, 'events', 'update') &&
    !can(scope, 'event_budgets', 'create') &&
    !can(scope, 'event_budgets', 'update') &&
    !collaboratorOk
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot change budgets on this event',
      data: { code: 'forbidden' },
    })
  }

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
    const lines = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_budgets',
      {
        filter: { event: { _eq: id } },
        fields: ['id', 'category_key', 'amount', 'notes', 'created_at'],
        sort: '-created_at',
        limit: -1,
      },
    )
    const mine = lines.data.find((row) => String(row.id) === lineId)
    if (!mine) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That budget line is not on this event',
        data: { code: 'not_found' },
      })
    }
    const latestForCategory = lines.data.find(
      (row) => String(row.category_key) === String(mine.category_key),
    )
    if (!latestForCategory || String(latestForCategory.id) !== lineId) {
      throw createError({
        statusCode: 409,
        statusMessage: 'Only the latest budget line for a category can be edited',
        data: { code: 'budget_line_superseded' },
      })
    }

    const merged = {
      category_key: hasOwn(body, 'category_key')
        ? body.category_key
        : String(mine.category_key),
      amount: hasOwn(body, 'amount') ? body.amount : mine.amount,
      notes: hasOwn(body, 'notes')
        ? body.notes === null
          ? undefined
          : body.notes
        : (mine.notes ?? undefined),
    }
    const parsed = budgetFormSchema.safeParse(merged)
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data

    const categories = await listItems<{ key: string; active: boolean }>(
      event,
      scope,
      'expense_categories',
      {
        filter: { key: { _eq: form.category_key } },
        fields: ['key', 'active'],
        limit: 1,
      },
    )
    const category = categories.data[0]
    if (!category) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That budget category is not on record',
        data: {
          code: 'unknown_category',
          fields: { category_key: 'Pick a listed category' },
        },
      })
    }
    if (!category.active) {
      throw createError({
        statusCode: 400,
        statusMessage: 'That budget category is retired',
        data: {
          code: 'category_inactive',
          fields: { category_key: 'Pick an active category' },
        },
      })
    }

    const categoryChanged = form.category_key !== String(mine.category_key)
    if (categoryChanged) {
      const target = lines.data.find(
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

    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'event_budgets',
      {
        ...toBudgetPayload(form, {
          event: id,
          recordedBy: scope.session.user.id,
        }),
      },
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
