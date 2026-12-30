import { z } from 'zod'
import {
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  type PortalScope,
} from '../../../../utils/portal'
import { requireFinanceEditor } from '../../../../utils/event-access'

type FinanceEvent = Parameters<typeof findScopedItem>[0]

const voidSchema = z.object({
  reason: z
    .string({ required_error: 'Give a reason for voiding this income' })
    .trim()
    .min(1, 'Give a reason for voiding this income')
    .max(500, 'Keep the reason under 500 characters'),
})

async function loadIncomeForVoid(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  incomeId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
  })
  const income = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_income',
    incomeId,
    { fields: ['id', 'event', 'voided_at'] },
  )
  if (String(income.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That income record is not on this event',
    })
  }
  if (income.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That income record has already been voided',
      data: { code: 'income_already_voided' },
    })
  }
  return income
}

/**
 * DELETE /api/events/:id/income/:incomeId — audited soft void. The row stays
 * in the register with voided_at/by/reason so reports and balances drop it
 * while the financial audit trail keeps who removed it and why.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const incomeId = getRouterParam(event, 'incomeId')
  if (!id || !incomeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and income ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot void programme finance on this event',
  )
  const body = ((await readBody(event).catch(() => null)) ?? {}) as Record<
    string,
    unknown
  >
  const parsed = voidSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  try {
    await loadIncomeForVoid(event, scope, id, incomeId)
    const now = new Date().toISOString()
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_income',
      incomeId,
      {
        voided_at: now,
        voided_by: scope.session.user.id,
        void_reason: parsed.data.reason,
        updated_at: now,
      },
    )
    return {
      data: {
        id: String(updated.id),
        voided: true,
        voided_at: now,
        void_reason: parsed.data.reason,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'income_store', '0297')
  }
})
