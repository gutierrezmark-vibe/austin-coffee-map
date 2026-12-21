import type { Category, Shop } from '../types'
import { haversineMeters } from './geo'

export const CATEGORY_META: Record<Category, { label: string; color: string; emoji: string }> = {
  local: { label: 'Local indie', color: '#ff8a3d', emoji: '☕' },
  'local-chain': { label: 'Austin chain', color: '#22c55e', emoji: '🌵' },
  bakery: { label: 'Bakery café', color: '#f5c542', emoji: '🥐' },
  'in-store': { label: 'In-store café', color: '#a855f7', emoji: '📚' },
  truck: { label: 'Truck / cart', color: '#ff3d8b', emoji: '🚚' },
  chain: { label: 'National chain', color: '#3b82f6', emoji: '🏷️' },
  tea: { label: 'Tea & boba', color: '#14b8a6', emoji: '🧋' },
}

const STOP = new Set(['coffee', 'cafe', 'café', 'the', 'co', 'company', 'roasters', 'roasting', 'bar', 'house', 'shop', 'and', 'austin', 'atx', 'espresso', 'too', 'bakery', 'truck', 'cart', 'coffeehouse'])

function tokens(name: string) {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)/g, ' ')
    .split(/\s+[–-]\s+|@/)[0]
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t))
}

export function sameShop(a: Pick<Shop, 'name' | 'lat' | 'lon'>, b: Pick<Shop, 'name' | 'lat' | 'lon'>) {
  const d = haversineMeters(a.lat, a.lon, b.lat, b.lon)
  if (d > 250) return false
  const ta = tokens(a.name), tb = tokens(b.name)
  const shared = ta.some((t) => tb.includes(t))
  if (shared) return true
  // Both names reduce to nothing ("Coffee Shop") — only merge when practically on top of each other.
  return d < 25 && (!ta.length || !tb.length)
}

type OsmFile = { updated: string; shops: Shop[] }

export interface SitePreview { image?: string; frame: boolean; checked: string }
/** Share picture + frame permission for each shop website, gathered daily by scripts/fetch-site-previews.mjs */
let SITE_PREVIEWS: Record<string, SitePreview> = {}
export const siteKey = (u: string) => u.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase()
export const sitePreview = (shop: Shop): SitePreview | undefined => (shop.website ? SITE_PREVIEWS[siteKey(shop.website)] : undefined)
export const siteUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`)

export async function loadBaseData() {
  const base = import.meta.env.BASE_URL
  const [bucket, osm, log] = await Promise.all([
    fetch(`${base}data/bucket-list.json`).then((r) => r.json()) as Promise<Shop[]>,
    fetch(`${base}data/osm-shops.json`).then((r) => r.json()) as Promise<OsmFile>,
    fetch(`${base}data/discovery-log.json`).then((r) => r.json()).catch(() => ({})) as Promise<Record<string, string>>,
    fetch(`${base}data/site-previews.json`).then((r) => r.json()).then((p) => { SITE_PREVIEWS = p }).catch(() => {}),
  ])
  for (const s of osm.shops) s.firstSeen = log[s.id]
  return { bucket, osm: osm.shops, osmUpdated: osm.updated }
}

/** Merge everything into one list, folding duplicates into the richer record. */
export function mergeShops(bucket: Shop[], osm: Shop[], discovered: Shop[], mine: Shop[]): Shop[] {
  const out: Shop[] = bucket.map((s) => ({ ...s, alsoIn: [] }))
  const add = (s: Shop) => {
    const twin = out.find((o) => sameShop(o, s))
    if (twin) {
      twin.alsoIn!.push(s.id)
      twin.openingHours ??= s.openingHours
      twin.phone ??= s.phone
      twin.menuUrl ??= s.menuUrl
      twin.website ??= s.website
      twin.instagram ??= s.instagram
      twin.address ??= s.address
      twin.googlePlaceId ??= s.googlePlaceId
      twin.outdoorSeating ||= s.outdoorSeating
      twin.wifi ||= s.wifi
      twin.driveThrough ||= s.driveThrough
      if (s.firstSeen && (!twin.firstSeen || s.firstSeen < twin.firstSeen) && twin.source !== 'bucket-list') twin.firstSeen = s.firstSeen
      return
    }
    out.push({ ...s, alsoIn: [] })
  }
  osm.forEach(add)
  discovered.forEach(add)
  mine.forEach((s) => out.push({ ...s, alsoIn: [] }))
  return out
}

export function isNew(s: Shop, days = 45) {
  if (!s.firstSeen || s.source === 'bucket-list') return false
  return Date.now() - new Date(s.firstSeen).getTime() < days * 86400000
}

export function reviewLinks(s: Shop) {
  const q = encodeURIComponent(`${s.name.replace(/\(.*?\)/g, '').trim()} ${s.address ?? 'Austin TX'}`)
  const nameOnly = encodeURIComponent(s.name.replace(/\(.*?\)/g, '').replace(/\s+–\s+.*$/, '').trim())
  return [
    { label: 'Google', url: `https://www.google.com/maps/search/?api=1&query=${q}`, color: '#4285f4' },
    { label: 'Yelp', url: `https://www.yelp.com/search?find_desc=${nameOnly}&find_loc=Austin%2C+TX`, color: '#ff1a1a' },
    { label: 'Austin Chronicle', url: `https://www.google.com/search?q=site%3Aaustinchronicle.com+${nameOnly}`, color: '#e4002b' },
    { label: 'Eater Austin', url: `https://www.google.com/search?q=site%3Aaustin.eater.com+${nameOnly}`, color: '#e60023' },
    { label: 'Reddit r/Austin', url: `https://www.reddit.com/r/Austin/search/?q=${nameOnly}`, color: '#ff4500' },
    { label: 'Instagram', url: s.instagram ? (s.instagram.startsWith('http') ? s.instagram : `https://instagram.com/${s.instagram.replace('@', '')}`) : `https://www.google.com/search?q=${nameOnly}+austin+instagram`, color: '#d62976' },
    { label: 'TripAdvisor', url: `https://www.tripadvisor.com/Search?q=${nameOnly}%20Austin`, color: '#34e0a1' },
  ]
}

export function menuLinks(s: Shop, website?: string) {
  const nameOnly = encodeURIComponent(s.name.replace(/\(.*?\)/g, '').replace(/\s+–\s+.*$/, '').trim())
  const links: { label: string; url: string }[] = []
  if (s.menuUrl) links.push({ label: 'Menu', url: s.menuUrl })
  const site = website ?? s.website
  if (site) links.push({ label: 'Website', url: site })
  links.push({ label: 'Find menu', url: `https://www.google.com/search?q=${nameOnly}+austin+menu` })
  links.push({ label: 'Menu photos (Yelp)', url: `https://www.yelp.com/search?find_desc=${nameOnly}+menu&find_loc=Austin%2C+TX` })
  return links
}
