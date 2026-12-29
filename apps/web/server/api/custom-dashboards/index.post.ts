import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { directusFetch } from '../../utils/directus'
import { dashboardConfigSchema, dashboardWidgetSchema } from '../../utils/query-builder'

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  items: z.array(dashboardWidgetSchema).max(24).optional(),
  config: dashboardConfigSchema.optional(),
})

/** POST /api/custom-dashboards — create over the owner's saved queries only. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const items = parsed.data.items ?? []
  const wanted = [...new Set(items.map((i) => i.queryId))]
  if (wanted.length > 0) {
    const owned = await listItems(event, scope, 'saved_queries', {
      filter: {
        _and: [{ user: { _eq: scope.session.user.id } }, { id: { _in: wanted } }],
      },
      fields: ['id'],
      limit: -1,
    })
    if (owned.data.length !== wanted.length) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A widget points at a saved query you do not own',
        data: { code: 'widget_query_not_owned' },
      })
    }
  }
  const now = new Date().toISOString()
  try {
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/custom_dashboards',
      {
        method: 'POST',
        accessToken: scope.token,
        body: {
          user: scope.session.user.id,
          name: parsed.data.name,
          items,
          config: parsed.data.config ?? {},
          created_at: now,
          updated_at: now,
        },
      },
    )
    return { data: created.data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'dashboard_store', '0176')
  }
})
