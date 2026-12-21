// Visits each shop's own website and records two things in
// public/data/site-previews.json, keyed by normalized website URL:
//   image: the page's share picture (og:image / twitter:image), used as a free photo
//   frame: whether the site allows being shown inside another page (for the Website tab)
// Run daily by GitHub Actions; a site is re-checked once its entry is 30 days old.
import { readFile, writeFile } from 'node:fs/promises'

const DATA = new URL('../public/data/', import.meta.url)
const OUT = new URL('site-previews.json', DATA)
const MAX_AGE_DAYS = 30
const CONCURRENCY = 8
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
// Social pages need a login and refuse framing; nothing useful to fetch.
const SKIP_HOST = /(^|\.)(facebook|instagram|fb|tiktok|twitter|x|linktr|yelp)\.(com|ee|me)$/i

export const siteKey = (u) => u.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase()

const readJson = async (name, fallback) => { try { return JSON.parse(await readFile(new URL(name, DATA), 'utf8')) } catch { return fallback } }
const bucket = await readJson('bucket-list.json', [])
const osm = (await readJson('osm-shops.json', { shops: [] })).shops
const prev = await readJson('site-previews.json', {})

const sites = new Map()
for (const s of [...bucket, ...osm]) if (s.website) sites.set(siteKey(s.website), s.website)

const today = new Date().toISOString().slice(0, 10)
const stale = (e) => !e || (Date.now() - Date.parse(e.checked)) / 864e5 > MAX_AGE_DAYS
const todo = [...sites.entries()].filter(([k]) => stale(prev[k]))
console.log(`${sites.size} shop websites, ${todo.length} to check`)

function metaImage(html, base) {
  const head = html.slice(0, 200_000)
  const tags = head.match(/<meta\b[^>]*>/gi) ?? []
  const want = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']
  const found = {}
  for (const t of tags) {
    const key = (t.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1] ?? '').toLowerCase()
    const val = t.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1]
    if (want.includes(key) && val && !found[key]) found[key] = val
  }
  let src = want.map((k) => found[k]).find(Boolean)
  src ??= head.match(/<link\b[^>]*rel\s*=\s*["']image_src["'][^>]*href\s*=\s*["']([^"']+)["']/i)?.[1]
  if (!src) return undefined
  try {
    const u = new URL(src.replace(/&amp;/g, '&'), base)
    if (u.protocol === 'http:') u.protocol = 'https:'
    return u.protocol === 'https:' ? u.href : undefined
  } catch { return undefined }
}

function frameable(res, finalUrl) {
  if (!finalUrl.startsWith('https:')) return false // an http page can't be framed inside an https site
  const xfo = (res.headers.get('x-frame-options') ?? '').toLowerCase()
  if (xfo.includes('deny') || xfo.includes('sameorigin')) return false
  const fa = (res.headers.get('content-security-policy') ?? '').match(/frame-ancestors([^;]*)/i)?.[1]?.trim()
  if (fa != null && !/(^|\s)(\*|https:)(\s|$)/.test(fa) && !fa.includes('github.io')) return false
  return true
}

async function check(url) {
  const start = /^https?:\/\//i.test(url) ? url : `https://${url}`
  if (SKIP_HOST.test(new URL(start).hostname)) return { frame: false, checked: today }
  for (const attempt of [start, start.replace(/^http:/i, 'https:')]) {
    try {
      const res = await fetch(attempt, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': UA, accept: 'text/html,*/*' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const html = (res.headers.get('content-type') ?? '').includes('html') ? await res.text() : ''
      return { image: metaImage(html, res.url), frame: frameable(res, res.url), checked: today }
    } catch (e) {
      if (attempt === start && start.startsWith('https:')) return { error: String(e.message ?? e).slice(0, 80), frame: false, checked: today }
    }
  }
  return { frame: false, checked: today }
}

const out = { ...prev }
let i = 0, images = 0
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (i < todo.length) {
    const [key, url] = todo[i++]
    const r = await check(url)
    // Keep a previously found image if the site was just temporarily down
    if (!r.image && r.error && prev[key]?.image) r.image = prev[key].image
    out[key] = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined))
  }
}))
// Drop sites no shop links to any more
for (const k of Object.keys(out)) if (!sites.has(k)) delete out[k]
images = Object.values(out).filter((e) => e.image).length
const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]))
await writeFile(OUT, JSON.stringify(sorted, null, 1))
console.log(`Wrote ${Object.keys(sorted).length} sites: ${images} with a photo, ${Object.values(sorted).filter((e) => e.frame).length} frameable.`)
