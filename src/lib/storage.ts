// Everything you write in the app lives in this browser's IndexedDB.
// Nothing is sent anywhere; use Export in Settings to back it up.
import { createStore, get, set, del, entries } from 'idb-keyval'
import type { DriveInfo, LivePlace, Settings, Shop, UserEntry } from '../types'

const userStore = createStore('acm-user', 'entries')
const cacheStore = createStore('acm-cache', 'kv')

export const DEFAULT_SETTINGS: Settings = { theme: 'dark', mapStyle: 'liberty', units: 'mi' }

export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await get('settings', userStore)) ?? {}) }
}
export const saveSettings = (s: Settings) => set('settings', s, userStore)

export async function loadUserEntries(): Promise<Record<string, UserEntry>> {
  return (await get('entries', userStore)) ?? {}
}
export const saveUserEntries = (e: Record<string, UserEntry>) => set('entries', e, userStore)

export async function loadMyShops(): Promise<Shop[]> {
  return (await get('myShops', userStore)) ?? []
}
export const saveMyShops = (s: Shop[]) => set('myShops', s, userStore)

export async function loadDiscovered(): Promise<Shop[]> {
  return (await get('discovered', userStore)) ?? []
}
export const saveDiscovered = (s: Shop[]) => set('discovered', s, userStore)

// ---- caches (safe to clear) ----
const LIVE_TTL = 6 * 60 * 60 * 1000 // refresh Google data after 6h

export async function getLive(shopId: string): Promise<LivePlace | undefined> {
  const v = (await get('live:' + shopId, cacheStore)) as LivePlace | undefined
  if (v && Date.now() - v.fetchedAt < LIVE_TTL) return v
  return undefined
}
export async function getLiveAny(shopId: string): Promise<LivePlace | undefined> {
  return get('live:' + shopId, cacheStore)
}
export const setLive = (shopId: string, v: LivePlace) => set('live:' + shopId, v, cacheStore)

export async function allLive(): Promise<Record<string, LivePlace>> {
  const out: Record<string, LivePlace> = {}
  for (const [k, v] of await entries(cacheStore)) {
    if (typeof k === 'string' && k.startsWith('live:')) out[k.slice(5)] = v as LivePlace
  }
  return out
}

export async function getDriveTable(homeKey: string): Promise<Record<string, DriveInfo> | undefined> {
  return get('drive:' + homeKey, cacheStore)
}
export const setDriveTable = (homeKey: string, t: Record<string, DriveInfo>) => set('drive:' + homeKey, t, cacheStore)

export async function clearCaches() {
  for (const [k] of await entries(cacheStore)) await del(k, cacheStore)
}

export async function exportAll() {
  return {
    app: 'austin-coffee-map',
    exportedAt: new Date().toISOString(),
    settings: { ...(await loadSettings()), googleKey: undefined, tomtomKey: undefined, vault: undefined },
    entries: await loadUserEntries(),
    myShops: await loadMyShops(),
    discovered: await loadDiscovered(),
  }
}

export async function importAll(data: unknown) {
  const d = data as Awaited<ReturnType<typeof exportAll>>
  if (!d || d.app !== 'austin-coffee-map') throw new Error('Not an Austin Coffee Map backup file')
  const cur = await loadSettings()
  await saveSettings({ ...cur, ...d.settings, googleKey: cur.googleKey, tomtomKey: cur.tomtomKey, vault: cur.vault })
  await saveUserEntries({ ...(await loadUserEntries()), ...d.entries })
  await saveMyShops(d.myShops ?? [])
  await saveDiscovered(d.discovered ?? [])
}
