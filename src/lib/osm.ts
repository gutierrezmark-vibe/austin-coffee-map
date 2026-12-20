// Live OpenStreetMap scan from the browser (same query the daily GitHub Action runs).
import type { Category, Shop } from '../types'

const BBOX = '30.08,-98.05,30.56,-97.50'
const QUERY = `[out:json][timeout:60];(nwr["amenity"="cafe"](${BBOX});nwr["shop"="coffee"](${BBOX});nwr["cuisine"~"coffee"](${BBOX}););out center tags;`
const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
const NATIONAL = /starbucks|dutch bros|dunkin|peet|scooter|tim hortons|black rifle|7 brew|biggby|panera|krispy|shipley|caribou|ziggi/i
const LOCAL_CHAIN = /summer moon|houndstooth|medici|merit|epoch|bennu|jo'?s coffee|figure 8|cuvee|mozart|genuine joe|spokesman|radio coffee|barrett|patika|easy tiger|quack|swedish hill|irie bean|seventh flag|greater goods/i

function category(t: Record<string, string>): Category {
  const name = t.name || ''
  const cuisine = (t.cuisine || '').toLowerCase()
  if (t.street_vendor === 'yes' || /truck|trailer|cart/i.test(name)) return 'truck'
  if (NATIONAL.test(name) || NATIONAL.test(t.brand || '')) return 'chain'
  if (LOCAL_CHAIN.test(name) || LOCAL_CHAIN.test(t.brand || '')) return 'local-chain'
  if (/bubble_tea|^tea$/.test(cuisine) && !/coffee/.test(cuisine)) return 'tea'
  if (/bakery|donut|pastry|kolache/.test(cuisine) || /bakery|panader|kolache|donut/i.test(name)) return 'bakery'
  return 'local'
}
const url = (u?: string) => (!u ? null : /^https?:\/\//i.test(u) ? u : `https://${u}`)

export async function scanOsm(): Promise<Shop[]> {
  let lastErr: unknown
  for (const ep of ENDPOINTS) {
    try {
      const res = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(QUERY), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      const text = await res.text()
      if (!res.ok || text.trimStart().startsWith('<')) throw new Error(`Overpass busy (${res.status})`)
      const els = JSON.parse(text).elements as { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[]
      return els
        .filter((e) => e.tags?.name && (e.lat ?? e.center?.lat) != null)
        .map((e) => {
          const t = e.tags!
          const line = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ')
          return {
            id: `osm-${e.type}-${e.id}`,
            name: t.name,
            category: category(t),
            address: line ? `${line}, ${t['addr:city'] || 'Austin'}, TX ${t['addr:postcode'] ?? ''}`.trim() : null,
            website: url(t.website || t['contact:website']),
            menuUrl: url(t['website:menu'] || t['menu:url']),
            phone: t.phone || t['contact:phone'] || null,
            openingHours: t.opening_hours || null,
            cuisine: t.cuisine || null,
            lat: (e.lat ?? e.center!.lat),
            lon: (e.lon ?? e.center!.lon),
            source: 'osm' as const,
          }
        })
    } catch (e) { lastErr = e }
  }
  throw lastErr
}
