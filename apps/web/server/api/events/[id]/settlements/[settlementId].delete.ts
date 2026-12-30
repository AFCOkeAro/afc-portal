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

const deleteSchema = z.object({
  reason: z
    .string({ required_error: 'Give a reason for deleting this retirement' })
    .trim()
    .min(1, 'Give a reason for deleting this retirement')
    .max(500, 'Keep the reason under 500 characters'),
})

async function loadSettlementForDelete(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  settlementId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
  })
  const settlement = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_settlements',
    settlementId,
    { fields: ['id', 'event', 'voided_at'] },
  )
  if (String(settlement.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That settlement is not on this event',
    })
  }
  if (settlement.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That retirement has already been deleted',
      data: { code: 'settlement_already_voided' },
    })
  }
  return settlement
}

/**
 * DELETE /api/events/:id/settlements/:settlementId — audited soft delete
 * for retired excess (for example a row reclassified as departmental return
 * income). The row stays with voided_at/by/reason while active ledgers,
 * balances and reports exclude it.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const settlementId = getRouterParam(event, 'settlementId')
  if (!id || !settlementId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and settlement ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot delete retired excess on this event',
  )
  const body = ((await readBody(event).catch(() => null)) ?? {}) as Record<
    string,
    unknown
  >
  const parsed = deleteSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  try {
    await loadSettlementForDelete(event, scope, id, settlementId)
    const now = new Date().toISOString()
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_settlements',
      settlementId,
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
    throwStoreUnavailable(error, 'settlement_store', '0300')
  }
})
