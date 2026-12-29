import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { printJobFields, type PrintJobRow } from '../../../../utils/event-print'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
} from '../../../../utils/portal'

/** GET /api/events/:id/print-jobs — badge queue for staff monitoring. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, COLLECTIONS.eventDevices, 'read')
  try {
    await findScopedItem(event, scope, 'events', id, {
      fields: ['id'],
      scope: eventScopeFilter(scope),
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_store', '0189')
  }
  try {
    const accessToken = await directusAdminToken(event)
    const res = await directusFetch<{ data: PrintJobRow[] }>(
      event,
      '/items/event_print_jobs',
      {
        accessToken,
        query: {
          filter: { event: { _eq: id } },
          fields: printJobFields(),
          sort: '-created_at',
          limit: 100,
        },
      },
    )
    const counts = { queued: 0, printing: 0, printed: 0, failed: 0 }
    for (const job of res.data) {
      if (job.status === 'queued') counts.queued += 1
      else if (job.status === 'printing') counts.printing += 1
      else if (job.status === 'printed') counts.printed += 1
      else if (job.status === 'failed') counts.failed += 1
    }
    return { data: res.data, meta: { counts } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_jobs', '0189')
  }
})
