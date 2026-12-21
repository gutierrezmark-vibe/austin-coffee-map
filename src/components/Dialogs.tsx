import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useApp } from '../store'
import { geocode } from '../lib/geo'
import * as db from '../lib/storage'
import { discoverCoffee } from '../lib/google'
import { scanOsm } from '../lib/osm'
import { googleTrafficMatrix, tomtomTrafficMany } from '../lib/routing'
import { useRows } from '../useShopList'
import type { Category, Shop } from '../types'
import { CATEGORY_META } from '../lib/data'
import { deriveVaultId, syncConfigured } from '../lib/sync'

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="modal-inner">
        <header><h2>{title}</h2><button className="close-btn static" onClick={onClose} aria-label="Close">✕</button></header>
        {open && children}
      </div>
    </dialog>
  )
}

export function HomeForm({ onDone }: { onDone?: () => void }) {
  const { settings, setSettings, clearDrive, toast } = useApp()
  const [q, setQ] = useState(settings.home?.label ?? '')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    const r = await geocode(q)
    setBusy(false)
    if (!r) { toast("Couldn't find that address", 'err'); return }
    clearDrive()
    setSettings({ home: { label: q, lat: r.lat, lon: r.lon } })
    toast('Home set: calculating drive times to every shop…', 'ok')
    onDone?.()
  }
  return (
    <form className="row-form" onSubmit={(e) => { e.preventDefault(); save() }}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Your home address, e.g. 123 Main St, Austin TX" autoComplete="street-address" />
      <button className="btn primary" disabled={busy || !q.trim()}>{busy ? 'Finding…' : 'Set home'}</button>
    </form>
  )
}

function SharedNotes() {
  const { settings, setSettings, syncState, syncError, toast } = useApp()
  const [phrase, setPhrase] = useState('')
  const [busy, setBusy] = useState(false)
  if (!syncConfigured()) return null
  async function connect() {
    if (phrase.trim().length < 8) { toast('Use at least 8 characters, e.g. ingrid-mark-latte-2026', 'err'); return }
    setBusy(true)
    const vault = await deriveVaultId(phrase)
    setBusy(false)
    setPhrase('')
    setSettings({ vault })
    toast('Sharing on: your notes now sync', 'ok')
  }
  const label = { off: 'Off', connecting: 'Connecting…', live: '● Live: changes sync both ways', error: '⚠︎ Problem syncing' }[syncState]
  return (
    <section className="set">
      <h3>👫 Shared notes</h3>
      <p className="fine">Enter the same passphrase on each of your devices (yours and Ingrid's). Stars, reviews, notes, tags, favorites and visited marks are then shared and update within seconds. The phrase itself is never stored or sent: it's turned into a private address for your notes.</p>
      {settings.vault ? (
        <>
          <p className={`sync-status ${syncState}`}>{label}</p>
          {syncError && <p className="fine">{syncError}</p>}
          <button className="btn" onClick={() => { setSettings({ vault: undefined }); toast('Sharing turned off on this device. Your notes stay here.') }}>Turn off sharing on this device</button>
        </>
      ) : (
        <form className="row-form" onSubmit={(e) => { e.preventDefault(); connect() }}>
          <input type="password" autoComplete="off" value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder="Shared passphrase, e.g. ingrid-mark-latte-2026" aria-label="Shared passphrase" />
          <button className="btn primary" disabled={busy}>{busy ? 'Connecting…' : 'Start sharing'}</button>
        </form>
      )}
    </section>
  )
}

export function Settings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp()
  const { settings, setSettings, toast, base, shops } = app
  const [gk, setGk] = useState(settings.googleKey ?? '')
  const [tk, setTk] = useState(settings.tomtomKey ?? '')
  const [sync, setSync] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function syncLive() {
    if (!settings.googleKey) return
    const list = shops.filter((s) => s.bucketList || app.entries[s.id]?.favorite)
    for (let i = 0; i < list.length; i++) {
      setSync(`${i + 1}/${list.length}`)
      await app.loadLive(list[i])
    }
    setSync(null)
    toast(`Live Google data loaded for ${list.length} shops`, 'ok')
  }
  async function doExport() {
    const blob = new Blob([JSON.stringify(await db.exportAll(), null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `austin-coffee-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
  }
  async function doImport(f: File) {
    try { await db.importAll(JSON.parse(await f.text())); await app.reloadUser(); toast('Backup restored', 'ok') } catch (e) { toast((e as Error).message, 'err') }
  }

  return (
    <Modal open={open} onClose={onClose} title="Settings" wide>
      <section className="set">
        <h3>🏠 Home</h3>
        <p className="fine">Used for distance, drive time and the rings on the map. Stored only in this browser.</p>
        <HomeForm />
        {settings.home && <p className="fine">Current: {settings.home.label} ({settings.home.lat.toFixed(4)}, {settings.home.lon.toFixed(4)})</p>}
      </section>

      <section className="set">
        <h3>⚡ Live data keys</h3>
        <p className="fine">
          Without keys the app uses free open data: OpenStreetMap hours and typical drive times. Add keys to turn on everything live. Keys stay in this browser and are never committed.
        </p>
        <label className="field">
          <span>Google Maps Platform key <small>live photos, ratings, reviews, hours, live-traffic drive times, new-shop discovery</small></span>
          <input value={gk} onChange={(e) => setGk(e.target.value)} placeholder="AIza…" spellCheck={false} />
        </label>
        <details className="fine how">
          <summary>How to get one (free monthly credit)</summary>
          <ol>
            <li>Open console.cloud.google.com → create a project → enable <b>Places API (New)</b> and <b>Routes API</b>.</li>
            <li>APIs &amp; Services → Credentials → Create API key.</li>
            <li>Restrict it: Application restriction <b>Websites</b> → add this site's address; API restriction → those two APIs.</li>
          </ol>
        </details>
        <label className="field">
          <span>TomTom key <small>live traffic overlay on the map + traffic drive times (free tier)</small></span>
          <input value={tk} onChange={(e) => setTk(e.target.value)} placeholder="TomTom API key" spellCheck={false} />
        </label>
        <details className="fine how">
          <summary>How to get one</summary>
          <ol><li>Sign up at developer.tomtom.com → Dashboard → copy your API key (Traffic + Routing are included free).</li></ol>
        </details>
        <div className="row-form">
          <button className="btn primary" onClick={() => { setSettings({ googleKey: gk.trim() || undefined, tomtomKey: tk.trim() || undefined }); toast('Keys saved', 'ok') }}>Save keys</button>
          <button className="btn" disabled={!settings.googleKey || !!sync} onClick={syncLive}>{sync ? `Loading ${sync}…` : 'Load live data for bucket list + favorites'}</button>
        </div>
      </section>

      <section className="set grid2">
        <label className="field"><span>Theme</span>
          <select value={settings.theme} onChange={(e) => setSettings({ theme: e.target.value as 'dark' | 'light' })}><option value="dark">Dark</option><option value="light">Light</option></select>
        </label>
        <label className="field"><span>Map style</span>
          <select value={settings.mapStyle} onChange={(e) => setSettings({ mapStyle: e.target.value as typeof settings.mapStyle })}>
            <option value="liberty">Liberty (colorful, 3D buildings)</option><option value="bright">Bright</option><option value="positron">Positron (light)</option><option value="dark">Dark</option>
          </select>
        </label>
        <label className="field"><span>Units</span>
          <select value={settings.units} onChange={(e) => setSettings({ units: e.target.value as 'mi' | 'km' })}><option value="mi">Miles</option><option value="km">Kilometers</option></select>
        </label>
      </section>

      <SharedNotes />

      <section className="set">
        <h3>💾 Your data</h3>
        <p className="fine">Reviews, stars, favorites, notes and tags are saved automatically in this browser, and shared when Shared notes is on. Export a backup any time.</p>
        <div className="row-form">
          <button className="btn" onClick={doExport}>Export backup</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Import backup</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
          <button className="btn" onClick={async () => { await db.clearCaches(); toast('Cached live data cleared'); location.reload() }}>Clear cached live data</button>
        </div>
        <p className="fine">OpenStreetMap data last synced {base.osmUpdated ? new Date(base.osmUpdated).toLocaleString() : '—'} (refreshes daily).</p>
      </section>
    </Modal>
  )
}

export function Discover({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp()
  const { settings, toast, select } = app
  const rows = useRows()
  const [busy, setBusy] = useState<string | null>(null)
  const [found, setFound] = useState<Shop[] | null>(null)
  const recent = rows.filter((r) => r.isNew).sort((a, b) => (b.shop.firstSeen ?? '').localeCompare(a.shop.firstSeen ?? ''))

  async function osm() {
    setBusy('Scanning OpenStreetMap…')
    try { const f = app.addOsmLive(await scanOsm()); setFound(f); toast(f.length ? `${f.length} new spots added` : 'No new spots on OpenStreetMap yet', 'ok') }
    catch (e) { toast((e as Error).message, 'err') }
    setBusy(null)
  }
  async function google() {
    if (!settings.googleKey) return
    try {
      const all = await discoverCoffee(settings.googleKey, (d, t) => setBusy(`Sweeping Austin on Google ${d}/${t}…`))
      const f = app.addDiscovered(all)
      setFound(f)
      toast(f.length ? `${f.length} new spots found on Google` : `Checked ${all.length} Google places: you already have them all`, 'ok')
    } catch (e) { toast((e as Error).message, 'err') }
    setBusy(null)
  }
  async function traffic() {
    const h = settings.home
    if (!h) return
    const near = [...rows].filter((r) => r.crowMeters != null).sort((a, b) => a.crowMeters! - b.crowMeters!).slice(0, 25).map((r) => r.shop)
    setBusy('Checking live traffic for your 25 nearest…')
    try {
      const t = settings.googleKey ? await googleTrafficMatrix(h, near, settings.googleKey) : await tomtomTrafficMany(h, near, settings.tomtomKey!)
      app.mergeDrive(t); toast(`Live traffic updated for ${Object.keys(t).length} shops`, 'ok')
    } catch (e) { toast((e as Error).message, 'err') }
    setBusy(null)
  }

  return (
    <Modal open={open} onClose={onClose} title="Discover new spots" wide>
      <p className="fine">A GitHub Action re-scans OpenStreetMap every morning and new places show up here with a ✨ NEW badge. You can also scan right now.</p>
      <div className="discover-actions">
        <button className="big-action" onClick={osm} disabled={!!busy}><span>🗺️</span><b>Scan OpenStreetMap</b><small>Free · community data</small></button>
        <button className="big-action" onClick={google} disabled={!!busy || !settings.googleKey}><span>🔎</span><b>Sweep Google Places</b><small>{settings.googleKey ? 'Uses your key · ~100 requests' : 'Needs a Google key'}</small></button>
        <button className="big-action" onClick={traffic} disabled={!!busy || !settings.home || !(settings.googleKey || settings.tomtomKey)}><span>🚦</span><b>Live traffic: 25 nearest</b><small>{settings.googleKey || settings.tomtomKey ? 'Uses your key' : 'Needs Google or TomTom key'}</small></button>
      </div>
      {busy && <div className="progress"><span className="spinner" />{busy}</div>}
      {found && found.length > 0 && (
        <>
          <h3>Just found</h3>
          <ShopMiniList shops={found} onPick={(id) => { select(id); onClose() }} />
        </>
      )}
      <h3>Recently opened or added ({recent.length})</h3>
      {recent.length ? <ShopMiniList shops={recent.map((r) => r.shop)} onPick={(id) => { select(id); onClose() }} /> : <p className="fine">Nothing new in the last 45 days. Check back after the next daily sync.</p>}
      <AddSpot onAdded={onClose} />
    </Modal>
  )
}

function ShopMiniList({ shops, onPick }: { shops: Shop[]; onPick: (id: string) => void }) {
  return (
    <ul className="mini-list">
      {shops.slice(0, 40).map((s) => (
        <li key={s.id}><button onClick={() => onPick(s.id)}>
          <span className="dot" style={{ background: CATEGORY_META[s.category].color }} />
          <b>{s.name}</b><small>{s.address ?? ''}</small>{s.firstSeen && <em>{s.firstSeen}</em>}
        </button></li>
      ))}
    </ul>
  )
}

function AddSpot({ onAdded }: { onAdded: () => void }) {
  const app = useApp()
  const [name, setName] = useState('')
  const [addr, setAddr] = useState('')
  const [cat, setCat] = useState<Category>('local')
  const [busy, setBusy] = useState(false)
  async function add() {
    setBusy(true)
    const g = await geocode(`${addr}, Austin TX`)
    setBusy(false)
    if (!g) { app.toast("Couldn't find that address", 'err'); return }
    const s: Shop = { id: 'mine-' + Date.now(), name, address: addr, category: cat, lat: g.lat, lon: g.lon, source: 'mine', firstSeen: new Date().toISOString().slice(0, 10) }
    app.addMyShop(s)
    app.toast(`${name} added`, 'ok')
    setName(''); setAddr('')
    setTimeout(() => app.select(s.id), 50)
    onAdded()
  }
  return (
    <details className="add-spot">
      <summary>➕ Add a spot yourself (pop-up, new truck, anything)</summary>
      <form className="row-form wrap" onSubmit={(e) => { e.preventDefault(); add() }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" required />
        <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Street address" required />
        <select value={cat} onChange={(e) => setCat(e.target.value as Category)}>
          {Object.entries(CATEGORY_META).map(([k, v]) => <option key={k} value={k}>{v.emoji} {v.label}</option>)}
        </select>
        <button className="btn primary" disabled={busy}>{busy ? 'Adding…' : 'Add'}</button>
      </form>
    </details>
  )
}
