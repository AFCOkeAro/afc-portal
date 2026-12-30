import { z } from 'zod'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'

type FinanceEvent = Parameters<typeof organiserFetch>[0]

const voidSchema = z.object({
  reason: z
    .string({ required_error: 'Give a reason for voiding this income' })
    .trim()
    .min(1, 'Give a reason for voiding this income')
    .max(500, 'Keep the reason under 500 characters'),
})

async function loadOrganiserIncomeForVoid(
  event: FinanceEvent,
  id: string,
  incomeId: string,
): Promise<Record<string, unknown>> {
  const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_income',
    {
      query: {
        filter: { _and: [{ id: { _eq: incomeId } }, { event: { _eq: id } }] },
        fields: 'id,event,voided_at',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  const existing = res.data?.[0]
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That income record is not on this event',
      data: { code: 'not_found' },
    })
  }
  if (existing.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That income record has already been voided',
      data: { code: 'income_already_voided' },
    })
  }
  return existing
}

/**
 * DELETE /api/organiser/events/:id/income/:incomeId — audited soft void from
 * the organiser budget area. The row keeps who voided it, when and why.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const incomeId = String(getRouterParam(event, 'incomeId') ?? '')
  if (!id || !incomeId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and income ids are required',
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)
  const body = ((await readBody(event).catch(() => null)) ?? {}) as Record<
    string,
    unknown
  >
  const parsed = voidSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  await loadOrganiserIncomeForVoid(event, id, incomeId)
  const now = new Date().toISOString()
  await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_income/${incomeId}`,
    {
      method: 'PATCH',
      body: {
        voided_at: now,
        voided_by: access.context.userId,
        void_reason: parsed.data.reason,
        updated_at: now,
      },
    },
  )
  return {
    data: {
      id: incomeId,
      voided: true,
      voided_at: now,
      void_reason: parsed.data.reason,
    },
  }
})
