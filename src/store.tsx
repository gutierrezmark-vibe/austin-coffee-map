import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { Category, DriveInfo, LivePlace, Settings, Shop, SortKey, UserEntry, View } from './types'
import * as db from './lib/storage'
import { loadBaseData, mergeShops, sameShop } from './lib/data'
import { fetchLive } from './lib/google'
import { osrmTable } from './lib/routing'
import { mergeEntries, pushEntry, pushMany, subscribeVault } from './lib/sync'

export interface Filters {
  categories: Set<Category>
  openNow: boolean
  favorites: boolean
  bucketOnly: boolean
  notVisited: boolean
  visited: boolean
  together: boolean
  newOnly: boolean
}

export const ALL_CATEGORIES: Category[] = ['local', 'local-chain', 'bakery', 'in-store', 'truck', 'chain', 'tea']

interface Toast { id: number; text: string; tone?: 'info' | 'ok' | 'err' }

function useAppStateImpl() {
  const [ready, setReady] = useState(false)
  const [settings, setSettingsState] = useState<Settings>(db.DEFAULT_SETTINGS)
  const [entries, setEntries] = useState<Record<string, UserEntry>>({})
  const [base, setBase] = useState<{ bucket: Shop[]; osm: Shop[]; osmUpdated: string }>({ bucket: [], osm: [], osmUpdated: '' })
  const [discovered, setDiscovered] = useState<Shop[]>([])
  const [myShops, setMyShops] = useState<Shop[]>([])
  const [live, setLive] = useState<Record<string, LivePlace>>({})
  const [drive, setDrive] = useState<Record<string, DriveInfo>>({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [view, setViewState] = useState<View>(() => (window.innerWidth < 760 ? 'map' : 'split'))
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('distance')
  const [filters, setFilters] = useState<Filters>({
    categories: new Set(ALL_CATEGORIES), openNow: false, favorites: false, bucketOnly: false, notVisited: false, visited: false, together: false, newOnly: false,
  })
  const [toasts, setToasts] = useState<Toast[]>([])
  const [driveProgress, setDriveProgress] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  const loadingLive = useRef(new Set<string>())

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Math.random()
    setToasts((t) => [...t, { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  // Boot
  useEffect(() => {
    ;(async () => {
      const [s, e, d, m, l, b] = await Promise.all([db.loadSettings(), db.loadUserEntries(), db.loadDiscovered(), db.loadMyShops(), db.allLive(), loadBaseData()])
      setSettingsState(s); setEntries(e); setDiscovered(d); setMyShops(m); setLive(l); setBase(b)
      if (s.home) {
        const t = await db.getDriveTable(homeKey(s.home))
        if (t) setDrive(t)
      }
      setReady(true)
    })()
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => { document.documentElement.dataset.theme = settings.theme }, [settings.theme])

  const shops = useMemo(() => mergeShops(base.bucket, base.osm, discovered, myShops), [base, discovered, myShops])
  const byId = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops])

  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((cur) => { const next = { ...cur, ...patch }; db.saveSettings(next); return next })
  }, [])

  // ---- Shared notes (passphrase sync) ----
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const vaultRef = useRef(settings.vault)
  vaultRef.current = settings.vault
  const [syncState, setSyncState] = useState<'off' | 'connecting' | 'live' | 'error'>('off')
  const [syncError, setSyncError] = useState<string | null>(null)

  useEffect(() => {
    const vault = settings.vault
    if (!ready || !vault) { setSyncState('off'); return }
    setSyncState('connecting')
    let unsub: (() => void) | undefined
    let cancelled = false
    subscribeVault(
      vault,
      (remote) => {
        const { merged, toUpload } = mergeEntries(entriesRef.current, remote)
        entriesRef.current = merged
        setEntries(merged)
        db.saveUserEntries(merged)
        if (Object.keys(toUpload).length) pushMany(vault, toUpload).catch((e) => setSyncError((e as Error).message))
        setSyncState('live'); setSyncError(null)
      },
      (msg) => { setSyncState('error'); setSyncError(msg) },
    ).then((u) => { if (cancelled) u(); else unsub = u }).catch((e) => { setSyncState('error'); setSyncError((e as Error).message) })
    return () => { cancelled = true; unsub?.() }
  }, [ready, settings.vault])

  const updateEntry = useCallback((id: string, patch: Partial<UserEntry>) => {
    const entry = { ...entriesRef.current[id], ...patch, updatedAt: Date.now() }
    const next = { ...entriesRef.current, [id]: entry }
    entriesRef.current = next
    setEntries(next)
    db.saveUserEntries(next)
    const vault = vaultRef.current
    if (vault) pushEntry(vault, id, entry).catch((e) => { setSyncState('error'); setSyncError((e as Error).message) })
  }, [])

  // Drive times for every shop from home (OSRM), filling in any missing ones.
  useEffect(() => {
    if (!ready || !settings.home) return
    const home = settings.home
    const missing = shops.filter((s) => !drive[s.id])
    if (!missing.length) return
    let cancelled = false
    ;(async () => {
      setDriveProgress(`Routing 0/${missing.length}`)
      const t = await osrmTable(home, missing, (n, total) => !cancelled && setDriveProgress(`Routing ${n}/${total}`))
      if (cancelled) return
      setDrive((cur) => {
        const next = { ...cur, ...t }
        // Mark unroutable shops so we do not retry them in a loop this session.
        for (const s of missing) if (!next[s.id]) next[s.id] = { meters: NaN, seconds: NaN }
        db.setDriveTable(homeKey(home), next)
        return next
      })
      setDriveProgress(null)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, settings.home?.lat, settings.home?.lon, shops.length])

  const mergeDrive = useCallback((t: Record<string, DriveInfo>) => {
    setDrive((cur) => {
      const next = { ...cur }
      for (const [k, v] of Object.entries(t)) next[k] = { ...cur[k], ...v, geometry: v.geometry ?? cur[k]?.geometry }
      if (settings.home) db.setDriveTable(homeKey(settings.home), next)
      return next
    })
  }, [settings.home])

  const loadLive = useCallback(async (shop: Shop, force = false) => {
    if (!settings.googleKey || loadingLive.current.has(shop.id)) return
    if (!force) {
      const cached = await db.getLive(shop.id)
      if (cached) { setLive((l) => ({ ...l, [shop.id]: cached })); return }
    }
    loadingLive.current.add(shop.id)
    try {
      const v = await fetchLive(shop, settings.googleKey)
      if (v) { await db.setLive(shop.id, v); setLive((l) => ({ ...l, [shop.id]: v })) }
    } catch (e) {
      toast(`Google: ${(e as Error).message}`, 'err')
    } finally {
      loadingLive.current.delete(shop.id)
    }
  }, [settings.googleKey, toast])

  const addDiscovered = useCallback((found: Shop[]) => {
    const fresh = found.filter((f) => !shops.some((s) => s.googlePlaceId === f.googlePlaceId || sameShop(s, f)))
    if (fresh.length) {
      setDiscovered((cur) => { const next = [...cur, ...fresh]; db.saveDiscovered(next); return next })
    }
    return fresh
  }, [shops])

  const addOsmLive = useCallback((found: Shop[]) => {
    const known = new Set(shops.flatMap((s) => [s.id, ...(s.alsoIn ?? [])]))
    const fresh = found.filter((f) => !known.has(f.id)).map((f) => ({ ...f, firstSeen: new Date().toISOString().slice(0, 10) }))
    if (fresh.length) setDiscovered((cur) => { const next = [...cur, ...fresh]; db.saveDiscovered(next); return next })
    return fresh
  }, [shops])

  const addMyShop = useCallback((s: Shop) => {
    setMyShops((cur) => { const next = [...cur, s]; db.saveMyShops(next); return next })
  }, [])
  const removeMyShop = useCallback((id: string) => {
    setMyShops((cur) => { const next = cur.filter((s) => s.id !== id); db.saveMyShops(next); return next })
  }, [])

  const setView = useCallback((v: View) => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void }
    if (doc.startViewTransition) doc.startViewTransition(() => flushSync(() => setViewState(v)))
    else setViewState(v)
  }, [])

  const select = useCallback((id: string | null) => setSelectedId(id), [])

  return {
    ready, settings, setSettings, entries, updateEntry, syncState, syncError, shops, byId, base, live, loadLive, drive, mergeDrive, driveProgress,
    selectedId, select, hoverId, setHoverId, view, setView, query, setQuery, sort, setSort, filters, setFilters,
    toasts, toast, now, addDiscovered, addOsmLive, discovered, myShops, addMyShop, removeMyShop,
    reloadUser: async () => { setEntries(await db.loadUserEntries()); setMyShops(await db.loadMyShops()); setDiscovered(await db.loadDiscovered()); setSettingsState(await db.loadSettings()) },
    clearDrive: () => setDrive({}),
  }
}

export const homeKey = (h: { lat: number; lon: number }) => `${h.lat.toFixed(4)},${h.lon.toFixed(4)}`

type AppState = ReturnType<typeof useAppStateImpl>
const Ctx = createContext<AppState | null>(null)
export function AppProvider({ children }: { children: ReactNode }) {
  const v = useAppStateImpl()
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>
}
// eslint-disable-next-line react-refresh/only-export-components
export function useApp() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}
