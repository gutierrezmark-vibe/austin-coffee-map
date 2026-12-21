import Fuse from 'fuse.js'
import { useMemo } from 'react'
import { useApp } from './store'
import { haversineMeters } from './lib/geo'
import { hoursStatus, type HoursStatus } from './lib/hours'
import { CATEGORY_META, isNew, sitePreview } from './lib/data'
import type { DriveInfo, LivePlace, Shop, UserEntry } from './types'

export interface Row {
  shop: Shop
  entry: UserEntry
  live?: LivePlace
  drive?: DriveInfo
  crowMeters?: number
  status: HoursStatus
  rating?: number
  isNew: boolean
  photo?: string // Google photo if a paid key gives one, else the shop website's share picture
}

export function useRows() {
  const { shops, entries, live, drive, settings, now } = useApp()
  return useMemo(() => {
    const h = settings.home
    return shops.map<Row>((shop) => {
      const lv = live[shop.id]
      const d = drive[shop.id]
      return {
        shop,
        // Spreadsheet checkboxes are the starting point; anything changed in the app wins.
        entry: { ...shop.sheet, ...entries[shop.id] },
        live: lv,
        drive: d && Number.isFinite(d.seconds) ? d : undefined,
        crowMeters: h ? haversineMeters(h.lat, h.lon, shop.lat, shop.lon) : undefined,
        status: hoursStatus(shop, lv, now),
        rating: lv?.rating ?? shop.listRating ?? undefined,
        isNew: isNew(shop),
        photo: lv?.photos[0]?.url ?? sitePreview(shop)?.image,
      }
    })
  }, [shops, entries, live, drive, settings.home, now])
}

export function useFilteredRows() {
  const rows = useRows()
  const { query, filters, sort } = useApp()
  const fuse = useMemo(
    () =>
      new Fuse(rows, {
        threshold: 0.28,
        ignoreLocation: true,
        keys: [
          { name: 'shop.name', weight: 3 },
          { name: 'shop.address', weight: 1 },
          { name: 'cat', weight: 1, getFn: (r) => CATEGORY_META[r.shop.category].label },
          { name: 'shop.cuisine', weight: 0.5 },
          { name: 'entry.notes', weight: 1.5 },
          { name: 'entry.review', weight: 1.5 },
          { name: 'entry.tags', weight: 1.5 },
          { name: 'live.editorialSummary', weight: 0.5 },
        ],
      }),
    [rows],
  )
  return useMemo(() => {
    let list = query.trim() ? fuse.search(query.trim()).map((r) => r.item) : rows
    list = list.filter((r) => {
      if (!filters.categories.has(r.shop.category)) return false
      if (filters.openNow && !(r.status.state === 'open' || r.status.state === 'closing')) return false
      if (filters.favorites && !r.entry.favorite) return false
      if (filters.bucketOnly && !r.shop.bucketList) return false
      if (filters.notVisited && r.entry.visited) return false
      if (filters.visited && !r.entry.visited) return false
      if (filters.together && !r.entry.together) return false
      if (filters.newOnly && !r.isNew) return false
      return true
    })
    if (!query.trim()) {
      const key = (r: Row) => {
        switch (sort) {
          case 'distance': return r.drive?.meters ?? r.crowMeters ?? 0
          case 'drive': return r.drive?.trafficSeconds ?? r.drive?.seconds ?? (r.crowMeters ?? 0) / 10
          case 'rating': return -(r.entry.myRating ?? r.rating ?? 0)
          case 'newest': return -(r.shop.firstSeen ? new Date(r.shop.firstSeen).getTime() : 0)
          default: return 0
        }
      }
      list = [...list].sort((a, b) => (sort === 'name' ? a.shop.name.localeCompare(b.shop.name) : key(a) - key(b)))
    }
    return list
  }, [rows, fuse, query, filters, sort])
}
