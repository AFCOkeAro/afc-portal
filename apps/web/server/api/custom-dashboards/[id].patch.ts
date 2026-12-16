import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { dashboardConfigSchema, dashboardWidgetSchema } from '../../utils/query-builder'

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  items: z.array(dashboardWidgetSchema).max(24).optional(),
  config: dashboardConfigSchema.optional(),
})

/** PATCH /api/custom-dashboards/:id — rename/reorder widgets/config (owner-checked). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id') ?? ''
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const owned = await listItems(event, scope, 'custom_dashboards', {
    filter: { _and: [{ id: { _eq: id } }, { user: { _eq: scope.session.user.id } }] },
    fields: ['id'],
    limit: 1,
  })
  if (!owned.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Custom dashboard not found',
      data: { code: 'custom_dashboard_not_found' },
    })
  }
  if (parsed.data.items && parsed.data.items.length > 0) {
    const wanted = [...new Set(parsed.data.items.map((i) => i.queryId))]
    const ownedQueries = await listItems(event, scope, 'saved_queries', {
      filter: {
        _and: [{ user: { _eq: scope.session.user.id } }, { id: { _in: wanted } }],
      },
      fields: ['id'],
      limit: -1,
    })
    if (ownedQueries.data.length !== wanted.length) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A widget points at a saved query you do not own',
        data: { code: 'widget_query_not_owned' },
      })
    }
  }
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (parsed.data.name !== undefined) body.name = parsed.data.name
  if (parsed.data.items !== undefined) body.items = parsed.data.items
  if (parsed.data.config !== undefined) body.config = parsed.data.config
  try {
    const updated = await updateItem(event, scope, 'custom_dashboards', id, body)
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'dashboard_store', '0176')
  }
})
