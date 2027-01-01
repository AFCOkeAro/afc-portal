import { z } from 'zod'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import {
  hasUsableCoordinates,
  insideNigeria,
  roundedCoordinate,
} from '../../utils/location-coordinates'
import {
  branchCollectionScope,
  findScopedItem,
  getPortalScope,
  scopeFilter,
  zoneScopeFilter,
} from '../../utils/portal'
import {
  COORDINATE_KINDS,
  coordinateAccess,
  coordinateCollection,
  coordinateLatLngFields,
  coordinatePatchFields,
} from '../../utils/portal-coordinates'

const schema = z.object({
  kind: z.enum(COORDINATE_KINDS),
  id: z.string().uuid('Choose a valid record'),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  overwrite: z.boolean().optional().default(false),
})

function fail(statusCode: number, statusMessage: string, code: string): never {
  throw createError({ statusCode, statusMessage, data: { code } })
}

/** POST /api/coordinates/set — save a staff member's phone location on a record. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    fail(400, 'Choose a record and enable phone location', 'validation_error')
  }
  const form = parsed.data
  const access = coordinateAccess(scope)
  if (!access[form.kind].update) {
    fail(
      403,
      `Your role cannot update ${form.kind} coordinates`,
      'coordinate_update_forbidden',
    )
  }
  if (!insideNigeria(form.latitude, form.longitude)) {
    fail(
      422,
      'That phone location is outside Nigeria — check location services',
      'coordinates_outside_nigeria',
    )
  }
  const [latField, lngField] = coordinateLatLngFields(form.kind)
  const collection = coordinateCollection(form.kind)
  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    collection,
    form.id,
    {
      fields: ['id', latField, lngField],
      scope: coordinateLookupScope(scope, form.kind),
    },
  )
  if (!form.overwrite && hasUsableCoordinates(row[latField], row[lngField])) {
    fail(409, 'This record already has coordinates', 'coordinates_already_set')
  }
  const latitude = roundedCoordinate(form.latitude)
  const longitude = roundedCoordinate(form.longitude)
  const token = await directusAdminToken(event)
  await directusFetch(event, `/items/${collection}/${form.id}`, {
    method: 'PATCH',
    accessToken: token,
    body: coordinatePatchFields(form.kind, latitude, longitude),
  })
  return { data: { kind: form.kind, id: form.id, latitude, longitude } }
})

function coordinateLookupScope(
  scope: Awaited<ReturnType<typeof getPortalScope>>,
  kind: string,
) {
  if (kind === 'branch') return branchCollectionScope(scope)
  if (kind === 'bsc') {
    if (scope.isArea) return {}
    return scope.zoneIds.length > 0
      ? zoneScopeFilter(scope)
      : { parent_branch: { _in: scope.branchIds } }
  }
  return scopeFilter(scope)
}
