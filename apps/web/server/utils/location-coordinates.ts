/** Shared coordinate helpers for Telegram phone-location capture. */

export const NIGERIA_BOUNDS = {
  minLat: 4,
  maxLat: 14,
  minLng: 2.5,
  maxLng: 15.5,
} as const

export function coordinateNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function hasUsableCoordinates(lat: unknown, lng: unknown): boolean {
  const latitude = coordinateNumber(lat)
  const longitude = coordinateNumber(lng)
  if (latitude === null || longitude === null) return false
  if (latitude === 0 && longitude === 0) return false
  return (
    latitude >= NIGERIA_BOUNDS.minLat &&
    latitude <= NIGERIA_BOUNDS.maxLat &&
    longitude >= NIGERIA_BOUNDS.minLng &&
    longitude <= NIGERIA_BOUNDS.maxLng
  )
}

export function insideNigeria(latitude: number, longitude: number): boolean {
  return (
    latitude >= NIGERIA_BOUNDS.minLat &&
    latitude <= NIGERIA_BOUNDS.maxLat &&
    longitude >= NIGERIA_BOUNDS.minLng &&
    longitude <= NIGERIA_BOUNDS.maxLng
  )
}

export function roundedCoordinate(value: number): number {
  return Math.round(value * 1e7) / 1e7
}
