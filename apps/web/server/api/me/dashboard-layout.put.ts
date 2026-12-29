import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { directusFetch } from '../../utils/directus'

/**
 * PUT /api/me/dashboard-layout — upsert the signed-in user's dashboard
 * layout document (0147). Created on first save.
 *
 * The policy row lets the owner insert their own document, so the create
 * path uses the caller's token; update goes through the same token.
 */
const schema = z.object({
  layout: z.record(z.string(), z.unknown()),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const userId = scope.session.user.id

  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const layout = parsed.data.layout

  try {
    const existing = await listItems<{ id: string }>(event, scope, 'dashboard_layouts', {
      filter: { user: { _eq: userId } },
      fields: ['id'],
      limit: 1,
    })
    const now = new Date().toISOString()
    if (existing.data[0]) {
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'dashboard_layouts',
        String(existing.data[0].id),
        { layout, updated_at: now },
      )
      return { data: updated }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/dashboard_layouts',
      {
        method: 'POST',
        accessToken: scope.token,
        body: { user: userId, layout, updated_at: now },
      },
    )
    return { data: created.data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'layout_store', '0147')
  }
})
