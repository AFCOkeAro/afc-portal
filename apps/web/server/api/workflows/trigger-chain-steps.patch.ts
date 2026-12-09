import { z } from 'zod'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../utils/portal'

const stepEditSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  sequence: z.number().int().min(0).max(999).optional(),
  delay_value: z.string().trim().max(40).nullable().optional(),
  channel_enabled: z.boolean().nullable().optional(),
  active: z.boolean().optional(),
  condition: z.record(z.unknown()).nullable().optional(),
})

/**
 * PATCH /api/workflows/trigger-chain/steps/:id — edit a trigger-chain step
 * (UX round 4). Name, order, wait, channel on/off, active flag and the
 * worker-evaluated gate condition. Campaign membership and template linkage
 * never move here. Same communications-create gate as the campaign
 * catalogue writers hold; failures carry code + fields.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'communications', 'create')

  const id = String(getRouterParam(event, 'id'))
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A step id is required' })
  }
  const parsed = stepEditSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)

  await findScopedItem<Record<string, unknown>>(event, scope, 'campaign_steps', id, {
    fields: ['id'],
  })
  const patch: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value !== undefined) patch[key] = value
  }
  if (Object.keys(patch).length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update',
      data: { code: 'empty_patch', fields: {} },
    })
  }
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
})
