import opening_hours from 'opening_hours'
import type { LivePlace, Shop } from '../types'

export type OpenState = 'open' | 'closing' | 'closed' | 'unknown'
export interface HoursStatus {
  state: OpenState
  label: string
  detail?: string
  source: 'google' | 'osm' | '24h' | 'none'
  week?: string[] // "Mon  7 AM – 3 PM"
}

const NOMINATIM = { lat: '30.27', lon: '-97.74', address: { country_code: 'us', state: 'Texas' } }
const ohCache = new Map<string, opening_hours | null>()

function parse(value: string) {
  if (!ohCache.has(value)) {
    try { ohCache.set(value, new opening_hours(value, NOMINATIM)) } catch { ohCache.set(value, null) }
  }
  return ohCache.get(value) ?? null
}

const fmtTime = (d: Date) =>
  d.toLocaleTimeString('en-US', { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined, timeZone: 'America/Chicago' })

function dayWord(d: Date, now: Date) {
  const opts = { timeZone: 'America/Chicago' } as const
  const a = d.toLocaleDateString('en-US', opts)
  if (a === now.toLocaleDateString('en-US', opts)) return ''
  const tomorrow = new Date(now.getTime() + 86400000)
  if (a === tomorrow.toLocaleDateString('en-US', opts)) return ' tomorrow'
  return ' ' + d.toLocaleDateString('en-US', { weekday: 'short', ...opts })
}

function osmWeek(oh: opening_hours, now: Date): string[] {
  const out: string[] = []
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  // Start the table on Monday for a familiar layout.
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  for (let i = 0; i < 7; i++) {
    const from = new Date(start.getTime() + i * 86400000)
    const to = new Date(from.getTime() + 86400000)
    const iv = oh.getOpenIntervals(from, to)
    const name = from.toLocaleDateString('en-US', { weekday: 'long' })
    if (!iv.length) out.push(`${name}: Closed`)
    else if (iv.length === 1 && iv[0][1].getTime() - iv[0][0].getTime() >= 86400000 - 60000) out.push(`${name}: Open 24 hours`)
    else out.push(`${name}: ${iv.map(([a, b]) => `${fmtTime(a)} – ${fmtTime(b)}`).join(', ')}`)
  }
  return out
}

/** Live Google hours win; otherwise OpenStreetMap opening_hours evaluated right now. */
export function hoursStatus(shop: Shop, live: LivePlace | undefined, now = new Date()): HoursStatus {
  if (live?.businessStatus === 'CLOSED_PERMANENTLY') return { state: 'closed', label: 'Permanently closed', source: 'google' }
  if (live?.businessStatus === 'CLOSED_TEMPORARILY') return { state: 'closed', label: 'Temporarily closed', source: 'google' }
  if (live && live.openNow !== undefined) {
    const close = live.nextCloseTime ? new Date(live.nextCloseTime) : undefined
    const open = live.nextOpenTime ? new Date(live.nextOpenTime) : undefined
    if (live.openNow) {
      const soon = close && close.getTime() - now.getTime() < 45 * 60000
      return {
        state: soon ? 'closing' : 'open',
        label: soon ? 'Closing soon' : 'Open now',
        detail: close ? `until ${fmtTime(close)}${dayWord(close, now)}` : 'Open 24 hours',
        source: 'google',
        week: live.weekdayText,
      }
    }
    return { state: 'closed', label: 'Closed', detail: open ? `opens ${fmtTime(open)}${dayWord(open, now)}` : undefined, source: 'google', week: live.weekdayText }
  }
  if (shop.openingHours) {
    const oh = parse(shop.openingHours)
    if (oh) {
      const isOpen = oh.getState(now)
      const next = oh.getNextChange(now)
      const week = osmWeek(oh, now)
      if (oh.getUnknown(now)) return { state: 'unknown', label: 'Hours vary', detail: oh.getComment(now), source: 'osm', week }
      if (isOpen) {
        const soon = next && next.getTime() - now.getTime() < 45 * 60000
        return {
          state: soon ? 'closing' : 'open',
          label: soon ? 'Closing soon' : 'Open now',
          detail: next ? `until ${fmtTime(next)}${dayWord(next, now)}` : 'Open 24/7',
          source: 'osm',
          week,
        }
      }
      return { state: 'closed', label: 'Closed', detail: next ? `opens ${fmtTime(next)}${dayWord(next, now)}` : undefined, source: 'osm', week }
    }
  }
  if (shop.hours24) return { state: 'open', label: 'Open now', detail: 'Open 24 hours', source: '24h' }
  return { state: 'unknown', label: 'Hours unknown', source: 'none' }
}
