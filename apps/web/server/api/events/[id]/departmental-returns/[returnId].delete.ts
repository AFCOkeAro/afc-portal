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
    .string({ required_error: 'Give a reason for deleting this departmental return' })
    .trim()
    .min(1, 'Give a reason for deleting this departmental return')
    .max(500, 'Keep the reason under 500 characters'),
})

async function loadReturnForDelete(
  event: FinanceEvent,
  scope: PortalScope,
  id: string,
  returnId: string,
): Promise<Record<string, unknown>> {
  await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
    fields: ['id'],
  })
  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'event_departmental_returns',
    returnId,
    { fields: ['id', 'event', 'voided_at'] },
  )
  if (String(row.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That departmental return is not on this event',
    })
  }
  if (row.voided_at) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That departmental return has already been deleted',
      data: { code: 'departmental_return_already_voided' },
    })
  }
  return row
}

/** DELETE /api/events/:id/departmental-returns/:returnId — audited delete. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const returnId = getRouterParam(event, 'returnId')
  if (!id || !returnId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Event and departmental return ids are required',
    })
  }
  await requireFinanceEditor(
    event,
    scope,
    id,
    'Your role cannot delete departmental returns on this event',
  )
  const body = ((await readBody(event).catch(() => null)) ?? {}) as Record<
    string,
    unknown
  >
  const parsed = deleteSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  try {
    await loadReturnForDelete(event, scope, id, returnId)
    const now = new Date().toISOString()
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_departmental_returns',
      returnId,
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
    throwStoreUnavailable(error, 'departmental_return_store', '0301')
  }
})
