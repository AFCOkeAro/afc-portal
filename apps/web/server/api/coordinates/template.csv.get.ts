import { csvResponse, getPortalScope } from '../../utils/portal'
import { coordinateAccess } from '../../utils/portal-coordinates'

/** GET /api/coordinates/template.csv — blank CSV template for coordinate imports. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const access = coordinateAccess(scope)
  if (!Object.values(access).some((entry) => entry.update)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot update coordinates',
      data: { code: 'coordinate_update_forbidden' },
    })
  }
  return csvResponse(event, 'coordinates-import-template.csv', [
    ['kind', 'id', 'latitude', 'longitude'],
  ])
})
