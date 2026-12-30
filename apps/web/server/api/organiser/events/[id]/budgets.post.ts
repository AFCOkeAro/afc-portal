import { budgetFormSchema, toBudgetPayload } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'

/** POST /api/organiser/events/:id/budgets — record a planned budget line (budget area). */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)

  const body = ((await readBody(event)) ?? {}) as Record<string, unknown>
  const parsed = budgetFormSchema.safeParse(body)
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
  return { data: { ...created.data, id: String(created.data.id) } }
})
