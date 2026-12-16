import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan } from '../../../utils/portal'
import { fetchAllOfficers, officerToken } from '../../../utils/youth-officers'

/** DELETE /api/youth/officers/:id — remove an officer within scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'delete')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An officer id is required' })
  const rows = await fetchAllOfficers(event, scope)
  if (!rows.some((row) => String(row.id) === id)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That youth officer was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  const token = await officerToken(event)
  await directusFetch(event, `/items/youth_officers/${id}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id, deleted: true } }
})
