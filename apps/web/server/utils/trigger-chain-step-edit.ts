import { z } from 'zod'
import type { H3Event } from 'h3'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from './portal'

const stepEditSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  sequence: z.number().int().min(0).max(999).optional(),
  delay_type: z
    .enum(['immediate', 'delay_hours', 'delay_days', 'weekly_cron', 'wait_for_event'])
    .optional(),
  delay_value: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().optional(),
  condition: z.record(z.unknown()).nullable().optional(),
})

/**
 * Shared handler for PATCH /api/workflows/trigger-chain/steps/:id and the
 * legacy /api/workflows/trigger-chain-steps route. Writes only real
 * campaign_steps columns (a channel on/off toggle is not a step column).
 */
export async function editTriggerChainStep(
  event: H3Event,
  id: string,
  rawBody?: unknown,
): Promise<{ data: Record<string, unknown> }> {
  const scope = await getPortalScope(event)
  requireCan(scope, 'communications', 'create')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A step id is required' })
  }
  const parsed = stepEditSchema.safeParse(
    rawBody === undefined ? await readBody(event) : rawBody,
  )
  if (!parsed.success) throwValidation(parsed.error)

  const existing = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'campaign_steps',
    id,
    { fields: ['id', 'delay_type', 'delay_value'] },
  )
  const patch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) patch[key] = value
  }
  // The editor labels the wait in days; a non-blank wait sets delay_days so
  // the tick worker actually honours the stored value.
  if (typeof patch.delay_value === 'string' && parsed.data.delay_type === undefined) {
    patch.delay_type = 'delay_days'
  }
  if (Object.keys(patch).length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update',
      data: { code: 'empty_patch', fields: {} },
    })
  }
  // Keep the old default untouched when a legacy caller omits the value.
  if (existing.delay_type === undefined) delete patch.delay_type
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'campaign_steps',
    id,
    { ...patch, updated_at: new Date().toISOString() } as Record<string, unknown>,
  )
  return {
    data: { ...updated, id: String((updated as Record<string, unknown>).id ?? id) },
  }
}
