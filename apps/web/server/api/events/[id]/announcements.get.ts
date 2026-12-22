import { directusFetch } from '../../../utils/directus'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
} from '../../../utils/portal'

/** GET /api/events/:id/announcements — event announcements for staff editors. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'events', 'read')
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const token = String(useRuntimeConfig(event).directusServerToken ?? '') || scope.token
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_announcements',
    {
      accessToken: token,
      query: {
        filter: { event: { _eq: id } },
        fields:
          'id,event,title,body,category,pinned,is_active,published_at,expires_at,created_at',
        sort: ['-pinned', '-published_at'],
        limit: 100,
      },
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  return {
    data: (res.data ?? []).map((row) => ({ ...row, id: String(row.id) })),
  }
})
