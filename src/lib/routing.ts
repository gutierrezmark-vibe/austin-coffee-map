// Drive time and distance from home.
// - OSRM (free, no key): road distance + typical drive time for every shop at once.
// - Google Routes API or TomTom (your key): live-traffic travel time and route.
import type { DriveInfo, Settings, Shop } from '../types'
import { decodePolyline } from './geo'

const OSRM = 'https://router.project-osrm.org'
type LL = { lat: number; lon: number }

export async function osrmTable(home: LL, shops: Shop[], onProgress?: (n: number, total: number) => void) {
  const out: Record<string, DriveInfo> = {}
  const CHUNK = 90
  for (let i = 0; i < shops.length; i += CHUNK) {
    const batch = shops.slice(i, i + CHUNK)
    const coords = [home, ...batch].map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';')
    try {
      const r = await fetch(`${OSRM}/table/v1/driving/${coords}?sources=0&annotations=duration,distance`)
      const j = await r.json()
      if (j.code === 'Ok') {
        batch.forEach((s, k) => {
          const sec = j.durations[0][k + 1]
          const m = j.distances[0][k + 1]
          if (sec != null && m != null) out[s.id] = { seconds: sec, meters: m }
        })
      }
    } catch { /* leave these without drive info; straight-line distance still shows */ }
    onProgress?.(Math.min(i + CHUNK, shops.length), shops.length)
    await new Promise((r) => setTimeout(r, 350)) // be polite to the shared demo server
  }
  return out
}

export async function osrmRoute(home: LL, to: LL): Promise<DriveInfo | null> {
  try {
    const r = await fetch(`${OSRM}/route/v1/driving/${home.lon},${home.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`)
    const j = await r.json()
    const route = j.routes?.[0]
    if (!route) return null
    return { meters: route.distance, seconds: route.duration, geometry: route.geometry.coordinates }
  } catch { return null }
}

const secs = (s?: string) => (s ? parseFloat(s) : undefined)

export async function googleTrafficRoute(home: LL, to: LL, key: string): Promise<DriveInfo> {
  const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: home.lat, longitude: home.lon } } },
      destination: { location: { latLng: { latitude: to.lat, longitude: to.lon } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
    }),
  })
  const j = await res.json()
  if (!res.ok) throw new Error(j?.error?.message || 'Google Routes error')
  const r = j.routes?.[0]
  return {
    meters: r.distanceMeters,
    seconds: secs(r.staticDuration) ?? secs(r.duration)!,
    trafficSeconds: secs(r.duration),
    trafficProvider: 'google',
    trafficAt: Date.now(),
    geometry: r.polyline?.encodedPolyline ? decodePolyline(r.polyline.encodedPolyline) : undefined,
  }
}

export async function tomtomTrafficRoute(home: LL, to: LL, key: string): Promise<DriveInfo> {
  const u = `https://api.tomtom.com/routing/1/calculateRoute/${home.lat},${home.lon}:${to.lat},${to.lon}/json?key=${encodeURIComponent(key)}&traffic=true&travelMode=car&computeTravelTimeFor=all&routeRepresentation=polyline`
  const j = await (await fetch(u)).json()
  const r = j.routes?.[0]
  if (!r) throw new Error(j?.detailedError?.message || 'TomTom routing error')
  return {
    meters: r.summary.lengthInMeters,
    seconds: r.summary.noTrafficTravelTimeInSeconds ?? r.summary.travelTimeInSeconds,
    trafficSeconds: r.summary.liveTrafficIncidentsTravelTimeInSeconds ?? r.summary.travelTimeInSeconds,
    trafficProvider: 'tomtom',
    trafficAt: Date.now(),
    geometry: r.legs?.[0]?.points?.map((p: { latitude: number; longitude: number }) => [p.longitude, p.latitude]),
  }
}

/** Best available route: live traffic if a key is set, else OSRM. */
export async function bestRoute(home: LL, to: LL, s: Settings): Promise<DriveInfo | null> {
  if (s.googleKey) { try { return await googleTrafficRoute(home, to, s.googleKey) } catch (e) { console.warn(e) } }
  if (s.tomtomKey) { try { return await tomtomTrafficRoute(home, to, s.tomtomKey) } catch (e) { console.warn(e) } }
  return osrmRoute(home, to)
}

/** Live-traffic times for many shops at once (Google Route Matrix, 1 origin × up to 50 per call). */
export async function googleTrafficMatrix(home: LL, shops: Shop[], key: string): Promise<Record<string, DriveInfo>> {
  const out: Record<string, DriveInfo> = {}
  for (let i = 0; i < shops.length; i += 50) {
    const batch = shops.slice(i, i + 50)
    const res = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,staticDuration,distanceMeters,condition',
      },
      body: JSON.stringify({
        origins: [{ waypoint: { location: { latLng: { latitude: home.lat, longitude: home.lon } } } }],
        destinations: batch.map((s) => ({ waypoint: { location: { latLng: { latitude: s.lat, longitude: s.lon } } } })),
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_AWARE',
      }),
    })
    const j = await res.json()
    if (!res.ok) throw new Error(j?.error?.message || j?.[0]?.error?.message || 'Google Route Matrix error')
    for (const el of j as { destinationIndex: number; duration?: string; staticDuration?: string; distanceMeters?: number; condition?: string }[]) {
      if (el.condition !== 'ROUTE_EXISTS') continue
      const s = batch[el.destinationIndex]
      out[s.id] = {
        meters: el.distanceMeters ?? 0,
        seconds: secs(el.staticDuration) ?? secs(el.duration)!,
        trafficSeconds: secs(el.duration),
        trafficProvider: 'google',
        trafficAt: Date.now(),
      }
    }
  }
  return out
}

export async function tomtomTrafficMany(home: LL, shops: Shop[], key: string) {
  const out: Record<string, DriveInfo> = {}
  for (const s of shops) {
    try { const r = await tomtomTrafficRoute(home, s, key); delete r.geometry; out[s.id] = r } catch { /* skip */ }
    await new Promise((r) => setTimeout(r, 220)) // TomTom free tier: ~5 requests/second
  }
  return out
}
