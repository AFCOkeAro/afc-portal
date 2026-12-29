import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { parseQuerySpec } from '../../utils/query-builder'

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(500).optional(),
  chart_type: z
    .enum(['scorecard', 'bar', 'donut', 'table', 'trend', 'progress'])
    .optional(),
  spec: z.unknown().optional(),
})

/** PATCH /api/queries/:id — update an owned saved query. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id') ?? ''
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const owned = await listItems(event, scope, 'saved_queries', {
    filter: { _and: [{ id: { _eq: id } }, { user: { _eq: scope.session.user.id } }] },
    fields: ['id'],
    limit: 1,
  })
  if (!owned.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Saved query not found',
      data: { code: 'query_not_found' },
    })
  }
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (parsed.data.name !== undefined) body.name = parsed.data.name
  if (parsed.data.description !== undefined) body.description = parsed.data.description
  if (parsed.data.chart_type !== undefined) body.chart_type = parsed.data.chart_type
  if (parsed.data.spec !== undefined) body.spec = parseQuerySpec(parsed.data.spec)
  try {
    const updated = await updateItem(event, scope, 'saved_queries', id, body)
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'query_store', '0176')
  }
})
