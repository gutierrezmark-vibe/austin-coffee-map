import { useEffect, useRef, useState } from 'react'
import { ALL_CATEGORIES, AppProvider, useApp } from './store'
import { useFilteredRows, useRows } from './useShopList'
import { MapView } from './components/MapView'
import { ListView } from './components/ListView'
import { Detail } from './components/Detail'
import { Discover, HomeForm, Modal, Settings } from './components/Dialogs'
import { CATEGORY_META } from './lib/data'
import type { SortKey, View } from './types'

export default function App() {
  return <AppProvider><Shell /></AppProvider>
}

function Shell() {
  const app = useApp()
  const { ready, view, selectedId, settings } = app
  const rows = useFilteredRows()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [discoverOpen, setDiscoverOpen] = useState(false)
  const [welcome, setWelcome] = useState(false)

  useEffect(() => { if (ready && !settings.home && !localStorage.getItem('acm-welcomed')) setWelcome(true) }, [ready, settings.home])

  if (!ready) return <Splash />
  return (
    <div className={`app view-${view} ${selectedId ? 'has-detail' : ''}`}>
      <Header onSettings={() => setSettingsOpen(true)} onDiscover={() => setDiscoverOpen(true)} />
      <FilterBar count={rows.length} />
      <main className="stage">
        {view !== 'list' && <section className="pane-map"><MapView rows={rows} /></section>}
        {view !== 'map' && <section className="pane-list"><ListView rows={rows} grid={view === 'list'} /></section>}
        {selectedId && <Detail />}
      </main>
      <Toasts />
      <Settings open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <Discover open={discoverOpen} onClose={() => setDiscoverOpen(false)} />
      <Modal open={welcome} onClose={() => { localStorage.setItem('acm-welcomed', '1'); setWelcome(false) }} title="Welcome to Austin Brew Atlas ☕">
        <p>Every coffee shop, café, cart and truck in Austin, with your bucket list built in. Start by setting your home so the app can show distance and drive time to each one.</p>
        <HomeForm onDone={() => { localStorage.setItem('acm-welcomed', '1'); setWelcome(false) }} />
        <p className="fine">Your address stays in this browser only. It is never added to the public site or the GitHub repo.</p>
      </Modal>
    </div>
  )
}

function Splash() {
  return (
    <div className="splash">
      <div className="cup"><span className="steam" /><span className="steam" /><span className="steam" />☕</div>
      <p>Brewing the map…</p>
    </div>
  )
}

function Header({ onSettings, onDiscover }: { onSettings: () => void; onDiscover: () => void }) {
  const { query, setQuery, view, setView, driveProgress, settings } = useApp()
  const all = useRows()
  const bucket = all.filter((r) => r.shop.bucketList)
  const visited = bucket.filter((r) => r.entry.visited).length
  const together = all.filter((r) => r.entry.together).length
  const visitedAll = all.filter((r) => r.entry.visited).length
  const newCount = all.filter((r) => r.isNew).length
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); input.current?.focus() }
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') { e.preventDefault(); input.current?.focus() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const pct = bucket.length ? visited / bucket.length : 0
  return (
    <header className="header glass">
      <div className="brand">
        <span className="logo">☕</span>
        <div><h1>Austin <span className="grad">Brew Atlas</span></h1><small>{all.length} spots · live</small></div>
      </div>
      <label className="search">
        <span aria-hidden>⌕</span>
        <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search shops, streets, your notes…" aria-label="Search" />
        {query ? <button onClick={() => setQuery('')} aria-label="Clear search">✕</button> : <kbd>⌘K</kbd>}
      </label>
      <div className="seg" role="tablist" aria-label="View">
        {(['map', 'split', 'list'] as View[]).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
            {{ map: '🗺️', split: '◫', list: '☰' }[v]} <span>{v[0].toUpperCase() + v.slice(1)}</span>
          </button>
        ))}
      </div>
      <div className="header-actions">
        <div className="progress-ring" title={`${visited} of ${bucket.length} bucket-list shops visited (${visitedAll} spots in all)`} style={{ ['--p' as string]: pct }}>
          <span>{visited}<small>/{bucket.length}</small></span>
        </div>
        <div className="ingrid-count" title={`${together} spots visited with Ingrid`}>👫<b>{together}</b></div>
        <button className="icon-pill" onClick={onDiscover} title="Discover new spots">✨{newCount ? <i className="count">{newCount}</i> : null}</button>
        <button className={`icon-pill ${!settings.home ? 'attention' : ''}`} onClick={onSettings} title="Settings">⚙️</button>
      </div>
      {driveProgress && <div className="header-progress"><span className="spinner" />{driveProgress}</div>}
    </header>
  )
}

function FilterBar({ count }: { count: number }) {
  const { filters, setFilters, sort, setSort, settings } = useApp()
  const all = useRows()
  const counts = Object.fromEntries(ALL_CATEGORIES.map((c) => [c, all.filter((r) => r.shop.category === c).length]))
  type Cat = (typeof ALL_CATEGORIES)[number]
  // Tap hides/shows a category. Double-tap or long-press shows only that one
  // (again to bring everything back).
  const toggleCat = (c: Cat) => setFilters((f) => {
    const next = new Set(f.categories)
    if (next.has(c)) next.delete(c)
    else next.add(c)
    return { ...f, categories: next.size ? next : new Set(ALL_CATEGORIES) }
  })
  const soloCat = (c: Cat) => setFilters((f) => {
    const alreadySolo = f.categories.size === 1 && f.categories.has(c)
    return { ...f, categories: alreadySolo ? new Set(ALL_CATEGORIES) : new Set([c]) }
  })
  const lastTap = useRef<{ c: Cat; t: number; before: Set<Cat> } | null>(null)
  const pressTimer = useRef<number | undefined>(undefined)
  const longPressed = useRef(false)
  const onCatClick = (c: Cat) => {
    if (longPressed.current) { longPressed.current = false; return }
    const now = Date.now()
    const prev = lastTap.current
    if (prev && prev.c === c && now - prev.t < 350) {
      lastTap.current = null
      // Undo the first tap's toggle, then solo from the original state
      setFilters((f) => ({ ...f, categories: new Set(prev.before) }))
      soloCat(c)
      return
    }
    lastTap.current = { c, t: now, before: new Set(filters.categories) }
    toggleCat(c)
  }
  const startPress = (c: Cat) => {
    window.clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(() => { longPressed.current = true; soloCat(c); navigator.vibrate?.(15) }, 550)
  }
  const endPress = () => window.clearTimeout(pressTimer.current)
  const allOn = filters.categories.size === ALL_CATEGORIES.length
  const flag = (k: 'openNow' | 'favorites' | 'bucketOnly' | 'notVisited' | 'visited' | 'together' | 'newOnly', label: string) => (
    <button className={`flag ${filters[k] ? 'on' : ''}`} onClick={() => setFilters((f) => ({ ...f, [k]: !f[k], ...(k === 'visited' ? { notVisited: false } : k === 'notVisited' ? { visited: false } : {}) }))}>{label}</button>
  )
  return (
    <div className="filterbar">
      <div className="scroller">
        <button className={`cat all ${allOn ? 'on' : ''}`} style={{ ['--c' as string]: '#a3a3a3' }} onClick={() => setFilters((f) => ({ ...f, categories: new Set(ALL_CATEGORIES) }))} disabled={allOn} title="Show every category">↺ All</button>
        {ALL_CATEGORIES.filter((c) => counts[c]).map((c) => {
          const m = CATEGORY_META[c]
          const on = filters.categories.has(c)
          return (
            <button
              key={c}
              className={`cat ${on ? 'on' : ''}`}
              style={{ ['--c' as string]: m.color }}
              aria-pressed={on}
              onClick={() => onCatClick(c)}
              onPointerDown={() => startPress(c)}
              onPointerUp={endPress}
              onPointerLeave={endPress}
              onContextMenu={(e) => e.preventDefault()}
              title={`Tap to ${on ? 'hide' : 'show'} · double-tap or hold to show only ${m.label}`}
            >
              <span className="dot" />{m.emoji} {m.label}<small>{counts[c]}</small>
            </button>
          )
        })}
        <span className="divider" />
        {flag('openNow', '🟢 Open now')}
        {flag('favorites', '♥ Favorites')}
        {flag('bucketOnly', '🪣 Bucket list')}
        {flag('notVisited', '○ Not visited')}
        {flag('visited', '✓ Visited')}
        {flag('together', '👫 With Ingrid')}
        {flag('newOnly', '✨ New')}
      </div>
      <div className="sort">
        <small>{count} shown</small>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
          <option value="distance">{settings.home ? 'Nearest to home' : 'Distance'}</option>
          <option value="drive">Shortest drive</option>
          <option value="rating">Top rated</option>
          <option value="newest">Newest</option>
          <option value="name">A → Z</option>
        </select>
      </div>
    </div>
  )
}

function Toasts() {
  const { toasts } = useApp()
  return <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}</div>
}
