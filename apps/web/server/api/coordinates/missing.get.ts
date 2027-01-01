import { getPortalScope } from '../../utils/portal'
import {
  COORDINATE_KINDS,
  coordinateAccess,
  loadMissingCoordinateItems,
  type CoordinateKind,
} from '../../utils/portal-coordinates'

/** GET /api/coordinates/missing — scoped records lacking usable map coordinates. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const access = coordinateAccess(scope)
  if (!Object.values(access).some((entry) => entry.read)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot read any coordinate registers',
      data: { code: 'coordinate_read_forbidden' },
    })
  }
  const items = await loadMissingCoordinateItems(event, scope, access)
  const counts = Object.fromEntries(
    COORDINATE_KINDS.map((kind) => [
      kind,
      items.filter((item) => item.kind === kind).length,
    ]),
  ) as Record<CoordinateKind, number>
  return {
    data: {
      items,
      counts,
      total: items.length,
      permissions: access,
      generated_at: new Date().toISOString(),
    },
  }
})
