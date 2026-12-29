import { expenseFormSchema, toExpensePayload } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../utils/organiser'
import { throwValidation } from '../../../../utils/portal'
import { resolveFinanceActorName } from '../../../../utils/finance-actors'

/** POST /api/organiser/events/:id/expenses — record spend (budget area). */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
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
  const parsed = expenseFormSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  const kinds = await organiserFetch<{ data: Array<{ key: string; active: boolean }> }>(
    event,
    '/items/expense_categories',
    {
      query: {
        filter: { key: { _eq: parsed.data.category } },
        fields: 'key,active',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  const kind = kinds.data[0]
  if (!kind || kind.active !== true) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Pick an active expense category',
      data: { code: 'validation_error', fields: { category: 'Pick a listed category' } },
    })
  }
  const transactionByName =
    parsed.data.transaction_by_name ||
    (await resolveFinanceActorName(
      event,
      access.context.userId,
      access.context.session.session.user,
    ))
  const created = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_expenses',
    {
      method: 'POST',
      body: {
        ...toExpensePayload(parsed.data, {
          branch: access.branch,
          zone: access.zone,
          recordedBy: access.context.userId,
          transactionByName,
        }),
        event: id,
      },
    },
  )
  return { data: { ...created.data, id: String(created.data.id) } }
})
