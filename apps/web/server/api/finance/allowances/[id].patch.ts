import { financeAllowancePatchSchema } from '@afc/shared'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/** PATCH /api/finance/allowances/:id — edit a staff allowance row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'finance_allowances', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An allowance id is required' })
  const existing = await listItems<{ id: string }>(event, scope, 'finance_allowances', {
    filter: { id: { _eq: id } },
    fields: ['id'],
    limit: 1,
  })
  if (!existing.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That allowance row was not found',
    })
  }
  const parsed = financeAllowancePatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const patch = parsed.data
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) body[key] = value
  }
  if (patch.zone_branch !== undefined && !patch.zone_branch) body.zone_branch = null
  if (patch.notes !== undefined && !patch.notes) body.notes = null
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_allowances',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
