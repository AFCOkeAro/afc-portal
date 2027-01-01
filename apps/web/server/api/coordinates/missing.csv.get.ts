import { csvResponse, getPortalScope } from '../../utils/portal'
import {
  coordinateAccess,
  loadMissingCoordinateItems,
  type CoordinateItem,
} from '../../utils/portal-coordinates'

const CSV_HEADER = [
  'kind',
  'id',
  'name',
  'code',
  'category',
  'branch',
  'zone',
  'address',
  'contact_name',
  'phone',
  'email',
  'latitude',
  'longitude',
]

function itemToCsvRow(item: CoordinateItem): string[] {
  return [
    item.kind,
    item.id,
    item.name,
    item.code ?? '',
    item.category ?? '',
    item.branch_name ?? '',
    item.zone_name ?? '',
    item.address,
    item.contact_name ?? '',
    item.phone ?? '',
    item.email ?? '',
    '',
    '',
  ]
}

/** GET /api/coordinates/missing.csv — field list export for coordinate capture. */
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
  const date = new Date().toISOString().slice(0, 10)
  return csvResponse(event, `missing-coordinates-${date}.csv`, [
    CSV_HEADER,
    ...items.map(itemToCsvRow),
  ])
})
