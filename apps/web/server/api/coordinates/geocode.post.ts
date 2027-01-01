import { z } from 'zod'
import { getPortalScope } from '../../utils/portal'
import { coordinateAccess } from '../../utils/portal-coordinates'
import { insideNigeria, roundedCoordinate } from '../../utils/location-coordinates'

const schema = z.object({
  address: z.string().trim().min(5, 'Enter a fuller address').max(300),
})

interface GeocodeHit {
  lat?: string | number
  lon?: string | number
  display_name?: string
}

async function fetchGeocodeHits(address: string): Promise<GeocodeHit[]> {
  if (String(process.env.NUXT_GEOCODE_DISABLED ?? '') === '1') {
    throw createError({
      statusCode: 503,
      statusMessage: 'Address geocoding is disabled',
      data: { code: 'geocode_disabled' },
    })
  }
  const base = String(
    process.env.NUXT_GEOCODE_URL ?? 'https://nominatim.openstreetmap.org/search',
  ).trim()
  const url = new URL(base)
  url.searchParams.set('format', 'jsonv2')
  url.searchParams.set('limit', '1')
  url.searchParams.set('countrycodes', 'ng')
  url.searchParams.set('q', address)
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': String(
        process.env.NUXT_GEOCODE_USER_AGENT ?? 'AFC-Portal/1.0 (https://afcokearo.org)',
      ),
    },
    signal: AbortSignal.timeout(9000),
  }).catch(() => null)
  if (!response?.ok) {
    throw createError({
      statusCode: 502,
      statusMessage: 'The geocoding service is unavailable',
      data: { code: 'geocode_unavailable' },
    })
  }
  const body = (await response.json().catch(() => [])) as GeocodeHit[] | GeocodeHit
  return Array.isArray(body) ? body : [body]
}

function validateGeocodeHit(hit: GeocodeHit | undefined): {
  latitude: number
  longitude: number
  display_name: string
} {
  const latitude = Number(hit?.lat)
  const longitude = Number(hit?.lon)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'No validated match found for that address',
      data: { code: 'geocode_not_found' },
    })
  }
  if (!insideNigeria(latitude, longitude)) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That address resolved outside Nigeria',
      data: { code: 'geocode_outside_nigeria' },
    })
  }
  return {
    latitude: roundedCoordinate(latitude),
    longitude: roundedCoordinate(longitude),
    display_name: String(hit?.display_name ?? ''),
  }
}

async function geocodeAddress(
  address: string,
): Promise<{ latitude: number; longitude: number; display_name: string }> {
  const hits = await fetchGeocodeHits(address)
  return validateGeocodeHit(hits[0])
}

/** POST /api/coordinates/geocode — optional validated geocode for a known address. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const access = coordinateAccess(scope)
  if (!Object.values(access).some((entry) => entry.read || entry.update)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot read coordinate registers',
      data: { code: 'coordinate_read_forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter an address to geocode',
      data: { code: 'validation_error', fields: { address: 'Enter a fuller address' } },
    })
  }
  return { data: await geocodeAddress(parsed.data.address) }
})
