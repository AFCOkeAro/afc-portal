import { directusFetch } from '../../../../utils/directus'
import { getPortalScope } from '../../../../utils/portal'
import { requireAccommodationAccess } from '../../../../utils/accommodation'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  const allocationId = getRouterParam(event, 'allocationId')
  if (!id || !allocationId)
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and allocation are required',
    })
  await requireAccommodationAccess(event, scope, id, 'update')

  const token = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token)
    throw createError({
      statusCode: 503,
      statusMessage: 'The accommodation store is not configured',
    })

  const allocation = await directusFetch<{ data: { event: string } | null }>(
    event,
    `/items/event_room_allocations/${allocationId}`,
    { accessToken: token, query: { fields: 'event' } },
  ).catch(() => null)
  if (!allocation?.data || String(allocation.data.event) !== id) {
    throw createError({ statusCode: 404, statusMessage: 'Allocation not found' })
  }

  await directusFetch(event, `/items/event_room_allocations/${allocationId}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id: allocationId, deleted: true } }
})
