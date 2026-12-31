export type DistanceUnits = 'meters' | 'feet'

export function formatDistance(
  m: number | null | undefined,
  units: DistanceUnits = 'meters',
): string {
  if (m === null || m === undefined) return '—'
  if (units === 'feet') {
    const feet = m * 3.28084
    if (feet < 5280) return `${Math.round(feet)} ft`
    return `${(m / 1609.344).toFixed(1)} mi`
  }
  if (m < 1000) return `${Math.round(m)} m`
  return `${(m / 1000).toFixed(1)} km`
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString()
}

/**
 * Where a photo sits relative to a task's completion circle:
 * edge distance = |distance from task point − radius|.
 */
export function circleRelation(
  distanceMeters: number | null | undefined,
  radiusMeters: number | null | undefined,
): { inside: boolean; edgeDistanceMeters: number } | null {
  if (distanceMeters === null || distanceMeters === undefined) return null
  if (radiusMeters === null || radiusMeters === undefined) return null
  return {
    inside: distanceMeters <= radiusMeters,
    edgeDistanceMeters: Math.abs(distanceMeters - radiusMeters),
  }
}

export function parseTags(input: string): string[] {
  return input
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
}

export interface GeoPoint {
  lat: number
  lng: number
}

/**
 * Current position with actionable errors. We always attempt the API —
 * even on plain HTTP (common for LAN-IP testing) — because some Chromium
 * setups allow insecure origins via flag:
 * chrome://flags/#unsafely-treat-insecure-origin-as-secure. When the
 * browser does block it, map that error to instructions instead of a
 * generic "permission denied".
 */
export async function getMyLocation(): Promise<GeoPoint> {
  // Native (Capacitor iOS/Android): use the plugin so location permission
  // is the app's own prompt, not WebKit's flaky per-origin web prompt.
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  if (cap?.isNativePlatform?.()) {
    try {
      const { Geolocation } = await import('@capacitor/geolocation')
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 })
      return { lat: pos.coords.latitude, lng: pos.coords.longitude }
    } catch {
      throw new Error(
        'Location permission denied or unavailable — enable Location for Scav in your device Settings, or enter coordinates manually below.',
      )
    }
  }
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser. Enter coordinates manually below.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        if (!window.isSecureContext || /secure/i.test(err.message)) {
          reject(
            new Error(
              'GPS is blocked on non-HTTPS pages. For HTTP testing in Chrome, add this origin at chrome://flags/#unsafely-treat-insecure-origin-as-secure (then relaunch). Otherwise use HTTPS/localhost, or enter coordinates below.',
            ),
          )
          return
        }
        const messages: Record<number, string> = {
          1: 'Location permission denied — allow location for this site in your browser settings, or enter coordinates manually below.',
          2: 'Position unavailable — your device could not determine its location. Try again, or enter coordinates manually below.',
          3: 'Location timed out — try again, or enter coordinates manually below.',
        }
        reject(new Error(messages[err.code] ?? err.message))
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    )
  })
}

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000
  const toRad = (x: number) => (x * Math.PI) / 180
  const dPhi = toRad(b.lat - a.lat)
  const dLmb = toRad(b.lng - a.lng)
  const h =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLmb / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Sort copy of tasks nearest-first; tasks without coordinates go last. */
export function sortByDistance<T extends { latitude: number | null; longitude: number | null }>(
  tasks: T[],
  origin: GeoPoint,
): T[] {
  return [...tasks].sort((x, y) => {
    const dx =
      x.latitude !== null && x.longitude !== null
        ? haversineMeters(origin, { lat: x.latitude, lng: x.longitude })
        : Number.POSITIVE_INFINITY
    const dy =
      y.latitude !== null && y.longitude !== null
        ? haversineMeters(origin, { lat: y.latitude, lng: y.longitude })
        : Number.POSITIVE_INFINITY
    return dx - dy
  })
}
