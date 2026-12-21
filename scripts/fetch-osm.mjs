// Pulls every coffee shop, café, cart and truck in the Austin area from
// OpenStreetMap (Overpass API) and writes public/data/osm-shops.json.
// Also keeps public/data/discovery-log.json: the date each place was first
// seen, which the app uses for its "New" badges. Run daily by GitHub Actions.
import { readFile, writeFile } from 'node:fs/promises'

const BBOX = '30.08,-98.05,30.56,-97.50' // S,W,N,E — greater Austin
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]
const QUERY = `[out:json][timeout:120];
(
  nwr["amenity"="cafe"](${BBOX});
  nwr["shop"="coffee"](${BBOX});
  nwr["cuisine"~"coffee"](${BBOX});
);
out center tags;`

const NATIONAL = /starbucks|dutch bros|dunkin|peet|scooter'?s|tim hortons|black rifle|7 brew|biggby|panera|krispy|shipley|caribou|ziggi|scooters/i
const LOCAL_CHAIN = /summer moon|houndstooth|medici|merit|epoch|bennu|jo'?s coffee|figure 8|cuvee|mozart|genuine joe|spokesman|radio coffee|barrett|patika|easy tiger|quack|swedish hill|irie bean|seventh flag|greater goods/i

async function overpass() {
  // The free Overpass servers are often busy: try every mirror, then wait
  // progressively longer (up to ~6 minutes in all) before giving up.
  let lastErr
  const waits = [0, 30, 90, 180]
  for (const wait of waits) {
    if (wait) { console.warn(`All mirrors busy; retrying in ${wait}s`); await new Promise((r) => setTimeout(r, wait * 1000)) }
    for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'austin-coffee-map/1.0 (github actions)' },
        body: 'data=' + encodeURIComponent(QUERY),
      })
      const text = await res.text()
      if (!res.ok || text.trimStart().startsWith('<')) throw new Error(`${url} → ${res.status} ${text.slice(0, 160).replace(/\s+/g, ' ')}`)
      return JSON.parse(text).elements
    } catch (e) {
      lastErr = e
      console.warn('Overpass endpoint failed:', e.message)
      await new Promise((r) => setTimeout(r, 5000))
    }
    }
  }
  throw lastErr
}

function category(t) {
  const name = t.name || ''
  const cuisine = (t.cuisine || '').toLowerCase()
  if (t.street_vendor === 'yes' || /truck|trailer|cart/i.test(name) || t.vending) return 'truck'
  if (NATIONAL.test(name) || NATIONAL.test(t.brand || '')) return 'chain'
  if (LOCAL_CHAIN.test(name) || LOCAL_CHAIN.test(t.brand || '')) return 'local-chain'
  if (/bubble_tea|^tea$/.test(cuisine) && !/coffee/.test(cuisine)) return 'tea'
  if (/bakery|donut|pastry|kolache/.test(cuisine) || t.shop === 'bakery' || /bakery|panader|kolache|donut/i.test(name)) return 'bakery'
  return 'local'
}

function address(t) {
  const line = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ')
  if (!line) return null
  const unit = t['addr:unit'] ? ` #${t['addr:unit']}` : ''
  const city = t['addr:city'] || 'Austin'
  return `${line}${unit}, ${city}, TX${t['addr:postcode'] ? ' ' + t['addr:postcode'] : ''}`
}

function normalizeUrl(u) {
  if (!u) return null
  return /^https?:\/\//i.test(u) ? u : `https://${u}`
}

// Optional: node scripts/fetch-osm.mjs saved-overpass.json (offline re-run)
let elements
try {
  elements = process.argv[2] ? JSON.parse(await readFile(process.argv[2], 'utf8')).elements : await overpass()
} catch (e) {
  // Busy servers are not worth a failure email: keep yesterday's data and try again tomorrow.
  console.log(`::warning::OpenStreetMap servers unavailable today, kept existing data (${e.message.slice(0, 120)})`)
  process.exit(0)
}
const shops = []
for (const e of elements) {
  const t = e.tags || {}
  if (!t.name) continue
  const lat = e.lat ?? e.center?.lat
  const lon = e.lon ?? e.center?.lon
  if (lat == null) continue
  shops.push({
    id: `osm-${e.type}-${e.id}`,
    name: t.name,
    category: category(t),
    address: address(t),
    website: normalizeUrl(t.website || t['contact:website']),
    menuUrl: normalizeUrl(t['website:menu'] || t['menu:url'] || t.menu),
    phone: t.phone || t['contact:phone'] || null,
    openingHours: t.opening_hours || null,
    cuisine: t.cuisine || null,
    brand: t.brand || null,
    instagram: t['contact:instagram'] || null,
    outdoorSeating: t.outdoor_seating === 'yes',
    wifi: /yes|wlan|wifi/.test(t.internet_access || ''),
    driveThrough: t.drive_through === 'yes',
    lat: +lat.toFixed(6),
    lon: +lon.toFixed(6),
    source: 'osm',
  })
}
shops.sort((a, b) => a.name.localeCompare(b.name))

// A busy mirror sometimes returns a truncated result. Never replace good data with a much smaller set.
const outPath = new URL('../public/data/osm-shops.json', import.meta.url)
try {
  const prev = JSON.parse(await readFile(outPath, 'utf8')).count
  if (shops.length < prev * 0.9) {
    console.log(`::warning::Got ${shops.length} shops vs ${prev} last time; looks truncated, kept existing data`)
    process.exit(0)
  }
} catch {}

const logPath = new URL('../public/data/discovery-log.json', import.meta.url)
let log = {}
try { log = JSON.parse(await readFile(logPath, 'utf8')) } catch {}
const today = new Date().toISOString().slice(0, 10)
const firstRun = Object.keys(log).length === 0
let added = 0
for (const s of shops) {
  if (!log[s.id]) { log[s.id] = firstRun ? '2026-01-01' : today; if (!firstRun) added++ }
}

await writeFile(outPath, JSON.stringify({ updated: new Date().toISOString(), count: shops.length, shops }, null, 1))
await writeFile(logPath, JSON.stringify(log, null, 1))
console.log(`Wrote ${shops.length} shops (${added} newly discovered).`)
