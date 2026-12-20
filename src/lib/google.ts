// Google Places API (New) — called straight from the browser with your own key.
// Gives live hours, ratings, review text, photos and "what they serve".
import type { LivePlace, Shop } from '../types'

const BASE = 'https://places.googleapis.com/v1'

const DETAIL_FIELDS = [
  'id', 'displayName', 'rating', 'userRatingCount', 'priceLevel', 'businessStatus',
  'currentOpeningHours', 'regularOpeningHours', 'photos', 'reviews', 'editorialSummary',
  'websiteUri', 'googleMapsUri', 'nationalPhoneNumber',
  'servesCoffee', 'servesBreakfast', 'servesBrunch', 'servesLunch', 'servesDessert',
  'servesVegetarianFood', 'servesBeer', 'servesWine', 'servesCocktails',
  'outdoorSeating', 'allowsDogs', 'goodForChildren', 'goodForGroups', 'restroom',
  'liveMusic', 'takeout', 'dineIn', 'delivery', 'curbsidePickup',
]
const MIN_FIELDS = ['id', 'displayName', 'rating', 'userRatingCount', 'currentOpeningHours', 'regularOpeningHours', 'photos', 'reviews', 'websiteUri', 'googleMapsUri']

async function call(path: string, key: string, fields: string[], body?: unknown) {
  const res = await fetch(BASE + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fields.join(',') },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error?.message || `Google Places error ${res.status}`)
  return json
}

export function photoUrl(name: string, key: string, w = 900) {
  return `${BASE}/${name}/media?maxWidthPx=${w}&key=${encodeURIComponent(key)}`
}

export async function findPlaceId(shop: Shop, key: string): Promise<string | null> {
  if (shop.googlePlaceId) return shop.googlePlaceId
  const cleanName = shop.name.replace(/\(.*?\)/g, '').replace(/\s+–\s+.*$/, '').trim()
  const j = await call('/places:searchText', key, ['places.id', 'places.displayName', 'places.location'], {
    textQuery: `${cleanName} ${shop.address ?? 'Austin TX'}`,
    locationBias: { circle: { center: { latitude: shop.lat, longitude: shop.lon }, radius: 400 } },
    pageSize: 3,
  })
  return j.places?.[0]?.id ?? null
}

const LABELS: Record<string, string> = {
  servesCoffee: 'Coffee', servesBreakfast: 'Breakfast', servesBrunch: 'Brunch', servesLunch: 'Lunch',
  servesDessert: 'Desserts', servesVegetarianFood: 'Vegetarian', servesBeer: 'Beer', servesWine: 'Wine',
  servesCocktails: 'Cocktails', outdoorSeating: 'Outdoor seating', allowsDogs: 'Dog friendly',
  goodForChildren: 'Kid friendly', goodForGroups: 'Good for groups', restroom: 'Restroom', liveMusic: 'Live music',
  takeout: 'Takeout', dineIn: 'Dine-in', delivery: 'Delivery', curbsidePickup: 'Curbside pickup',
}

export async function fetchLive(shop: Shop, key: string): Promise<LivePlace | null> {
  const id = await findPlaceId(shop, key)
  if (!id) return null
  let p
  try { p = await call(`/places/${id}`, key, DETAIL_FIELDS) } catch { p = await call(`/places/${id}`, key, MIN_FIELDS) }
  const serves: string[] = []
  const amenities: string[] = []
  for (const [k, label] of Object.entries(LABELS)) if (p[k] === true) (k.startsWith('serves') ? serves : amenities).push(label)
  const cur = p.currentOpeningHours
  return {
    placeId: id,
    fetchedAt: Date.now(),
    name: p.displayName?.text,
    rating: p.rating,
    ratingCount: p.userRatingCount,
    priceLevel: p.priceLevel,
    businessStatus: p.businessStatus,
    openNow: cur?.openNow ?? p.regularOpeningHours?.openNow,
    weekdayText: cur?.weekdayDescriptions ?? p.regularOpeningHours?.weekdayDescriptions,
    nextCloseTime: cur?.nextCloseTime,
    nextOpenTime: cur?.nextOpenTime,
    photos: (p.photos ?? []).slice(0, 10).map((ph: { name: string; authorAttributions?: { displayName: string }[] }) => ({
      url: photoUrl(ph.name, key),
      attribution: ph.authorAttributions?.[0]?.displayName,
    })),
    reviews: (p.reviews ?? []).map((r: { authorAttribution?: { displayName?: string; photoUri?: string; uri?: string }; rating: number; text?: { text: string }; originalText?: { text: string }; relativePublishTimeDescription: string; googleMapsUri?: string }) => ({
      author: r.authorAttribution?.displayName ?? 'Google user',
      authorPhoto: r.authorAttribution?.photoUri,
      rating: r.rating,
      text: r.text?.text ?? r.originalText?.text ?? '',
      when: r.relativePublishTimeDescription,
      url: r.googleMapsUri ?? r.authorAttribution?.uri,
    })),
    editorialSummary: p.editorialSummary?.text,
    website: p.websiteUri,
    mapsUrl: p.googleMapsUri,
    phone: p.nationalPhoneNumber,
    serves,
    amenities,
  }
}

/** Sweep greater Austin in a grid and return every coffee place Google knows about. */
export async function discoverCoffee(key: string, onProgress?: (done: number, total: number) => void): Promise<Shop[]> {
  const S = 30.12, N = 30.54, W = -97.98, E = -97.55
  const rows = 4, cols = 4
  const out = new Map<string, Shop>()
  const queries = ['coffee shop', 'coffee truck']
  const total = rows * cols * queries.length
  let done = 0
  for (const textQuery of queries) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const low = { latitude: S + ((N - S) * r) / rows, longitude: W + ((E - W) * c) / cols }
        const high = { latitude: S + ((N - S) * (r + 1)) / rows, longitude: W + ((E - W) * (c + 1)) / cols }
        let pageToken: string | undefined
        for (let page = 0; page < 3; page++) {
          const j = await call('/places:searchText', key,
            ['places.id', 'places.displayName', 'places.location', 'places.formattedAddress', 'places.types', 'places.businessStatus', 'places.websiteUri', 'places.rating', 'nextPageToken'],
            { textQuery, locationRestriction: { rectangle: { low, high } }, pageSize: 20, pageToken })
          for (const p of j.places ?? []) {
            if (p.businessStatus === 'CLOSED_PERMANENTLY') continue
            const types: string[] = p.types ?? []
            if (!types.some((t) => /cafe|coffee|bakery|food_truck|tea/.test(t)) && !/coffee|caf/i.test(p.displayName?.text ?? '')) continue
            out.set(p.id, {
              id: 'g-' + p.id,
              googlePlaceId: p.id,
              name: p.displayName?.text ?? 'Coffee',
              category: /truck|trailer|cart/i.test(p.displayName?.text ?? '') || types.includes('food_truck') ? 'truck' : types.includes('bakery') ? 'bakery' : 'local',
              address: p.formattedAddress?.replace(/, USA$/, '') ?? null,
              website: p.websiteUri ?? null,
              lat: p.location.latitude,
              lon: p.location.longitude,
              source: 'google',
              firstSeen: new Date().toISOString().slice(0, 10),
            })
          }
          pageToken = j.nextPageToken
          if (!pageToken) break
        }
        onProgress?.(++done, total)
      }
    }
  }
  return [...out.values()]
}
