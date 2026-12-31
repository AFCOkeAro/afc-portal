export interface PhoneLocation {
  latitude: number
  longitude: number
  accuracy?: number
}

/** Read the device GPS in Telegram WebView / mobile browser. */
export function getPhoneLocation(): Promise<PhoneLocation> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(
      new Error(
        'Phone location is not available in this browser. Turn location on and try again.',
      ),
    )
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : undefined,
        })
      },
      (error) => {
        const messages: Record<number, string> = {
          1: 'Location permission was denied. Allow location access for Telegram and try again.',
          2: 'Phone location is unavailable. Turn location services on and try again.',
          3: 'Getting your phone location timed out. Move to an open spot and try again.',
        }
        reject(new Error(messages[error.code] ?? 'Could not read your phone location.'))
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  })
}
