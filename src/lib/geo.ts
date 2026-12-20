export const AUSTIN_CENTER: [number, number] = [-97.7431, 30.2672]

export function haversineMeters(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(bLat - aLat)
  const dLon = toRad(bLon - aLon)
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

export function formatDistance(m: number, units: 'mi' | 'km') {
  if (units === 'km') return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`
  const mi = m / 1609.344
  return mi < 0.1 ? `${Math.round(m * 3.281)} ft` : `${mi.toFixed(mi < 10 ? 1 : 0)} mi`
}

export function formatDuration(s: number) {
  const m = Math.round(s / 60)
  if (m < 60) return `${Math.max(1, m)} min`
  return `${Math.floor(m / 60)} h ${m % 60} m`
}

export function bearingLabel(aLat: number, aLon: number, bLat: number, bLon: number) {
  const y = Math.sin(((bLon - aLon) * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180)
  const x =
    Math.cos((aLat * Math.PI) / 180) * Math.sin((bLat * Math.PI) / 180) -
    Math.sin((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.cos(((bLon - aLon) * Math.PI) / 180)
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]
}

/** Address → coordinates, in the browser. Nominatim first, Photon as backup. */
export async function geocode(q: string): Promise<{ label: string; lat: number; lon: number } | null> {
  try {
    const u = new URL('https://nominatim.openstreetmap.org/search')
    u.search = new URLSearchParams({ q, format: 'json', limit: '1', countrycodes: 'us' }).toString()
    const r = await fetch(u, { signal: AbortSignal.timeout(9000) })
    const d = await r.json()
    if (d[0]) return { label: d[0].display_name.split(',').slice(0, 3).join(','), lat: +d[0].lat, lon: +d[0].lon }
  } catch { /* fall through */ }
  try {
    const u = new URL('https://photon.komoot.io/api/')
    u.search = new URLSearchParams({ q, limit: '1', lat: '30.27', lon: '-97.74' }).toString()
    const d = await (await fetch(u, { signal: AbortSignal.timeout(9000) })).json()
    const f = d.features?.[0]
    if (f) {
      const p = f.properties
      return { label: [p.housenumber, p.street, p.city].filter(Boolean).join(' '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }
    }
  } catch { /* none */ }
  return null
}

/** Google encoded polyline → [lon, lat][] */
export function decodePolyline(str: string): [number, number][] {
  let index = 0, lat = 0, lng = 0
  const out: [number, number][] = []
  while (index < str.length) {
    for (const which of [0, 1]) {
      let result = 0, shift = 0, b
      do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5 } while (b >= 0x20)
      const delta = result & 1 ? ~(result >> 1) : result >> 1
      if (which === 0) lat += delta
      else lng += delta
    }
    out.push([lng / 1e5, lat / 1e5])
  }
  return out
}

/** A ring of `radius` meters around a point, as GeoJSON coordinates. */
export function circle(lon: number, lat: number, radius: number, steps = 96): [number, number][] {
  const out: [number, number][] = []
  const dLat = radius / 111320
  const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180))
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2
    out.push([lon + dLon * Math.cos(t), lat + dLat * Math.sin(t)])
  }
  return out
}
