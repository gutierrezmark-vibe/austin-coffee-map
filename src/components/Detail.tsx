import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../store'
import { useRows } from '../useShopList'
import { CategoryChip, ShopArt, ShopImage, Stars, StatusChip } from './bits'
import { CATEGORY_META, menuLinks, reviewLinks, sitePreview, siteUrl } from '../lib/data'
import { bearingLabel, formatDistance, formatDuration } from '../lib/geo'
import { bestRoute } from '../lib/routing'

type Tab = 'overview' | 'reviews' | 'menu' | 'site' | 'mine'

export function Detail() {
  const app = useApp()
  const { selectedId, select, settings, updateEntry, loadLive, mergeDrive, toast } = app
  const rows = useRows()
  const row = useMemo(() => rows.find((r) => r.shop.id === selectedId), [rows, selectedId])
  const [tab, setTab] = useState<Tab>('overview')
  const [photoIdx, setPhotoIdx] = useState(0)
  const [routing, setRouting] = useState(false)
  const sheet = useRef<HTMLElement>(null)

  useEffect(() => { setTab('overview'); setPhotoIdx(0); sheet.current?.scrollTo({ top: 0 }) }, [selectedId])
  useEffect(() => { if (row) loadLive(row.shop) }, [row?.shop.id, settings.googleKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && select(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [select])

  if (!row) return null
  const { shop, entry, live, status, drive } = row
  const preview = sitePreview(shop)
  const photos = live?.photos.length ? live.photos : preview?.image ? [{ url: preview.image, attribution: 'the shop\'s website' }] : []
  const website = live?.website ?? shop.website ?? undefined
  const h = settings.home
  const meta = CATEGORY_META[shop.category]
  const dirUrl = h
    ? `https://www.google.com/maps/dir/?api=1&origin=${h.lat},${h.lon}&destination=${encodeURIComponent(shop.name + ' ' + (shop.address ?? ''))}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${shop.lat},${shop.lon}`
  const appleUrl = `https://maps.apple.com/?daddr=${shop.lat},${shop.lon}${h ? `&saddr=${h.lat},${h.lon}` : ''}&dirflg=d`
  const delay = drive?.trafficSeconds && drive.seconds ? drive.trafficSeconds - drive.seconds : 0
  const hasTrafficKey = !!(settings.googleKey || settings.tomtomKey)

  async function refreshTraffic() {
    if (!h) return
    setRouting(true)
    const r = await bestRoute(h, shop, settings)
    setRouting(false)
    if (r) { mergeDrive({ [shop.id]: r }); if (!r.trafficSeconds) toast('No live-traffic key set: showing typical drive time') }
  }

  return (
    <aside className="detail glass-strong" ref={sheet} aria-label={`${shop.name} details`}>
      <div className="detail-hero">
        {photos.length ? (
          <>
            <ShopImage key={photos[photoIdx]?.url} src={photos[photoIdx]?.url} shop={shop} className="hero-art" alt={`${shop.name} photo`} />
            {photos.length > 1 && (
              <div className="hero-nav">
                <button onClick={() => setPhotoIdx((photoIdx - 1 + photos.length) % photos.length)} aria-label="Previous photo">‹</button>
                <span>{photoIdx + 1}/{photos.length}</span>
                <button onClick={() => setPhotoIdx((photoIdx + 1) % photos.length)} aria-label="Next photo">›</button>
              </div>
            )}
            {photos[photoIdx]?.attribution && <small className="hero-credit">📷 {photos[photoIdx].attribution}{live?.photos.length ? ' via Google' : ''}</small>}
          </>
        ) : (
          <ShopArt shop={shop} className="hero-art" />
        )}
        <button className="close-btn" onClick={() => select(null)} aria-label="Close">✕</button>
        <div className="hero-actions">
          <button className={`pill-btn ${entry.favorite ? 'fav-on' : ''}`} onClick={() => updateEntry(shop.id, { favorite: !entry.favorite })}>
            {entry.favorite ? '♥ Favorite' : '♡ Favorite'}
          </button>
          <button
            className={`pill-btn ${entry.visited ? 'visit-on' : ''}`}
            onClick={() => updateEntry(shop.id, { visited: !entry.visited, visitedOn: !entry.visited ? new Date().toISOString().slice(0, 10) : entry.visitedOn })}
          >{entry.visited ? '✓ Visited' : '○ Mark visited'}</button>
          <button
            className={`pill-btn ${entry.together ? 'together-on' : ''}`}
            title="Visited together with Ingrid"
            onClick={() => updateEntry(shop.id, entry.together ? { together: false } : { together: true, visited: true })}
          >{entry.together ? '👫 With Ingrid' : '👫 Ingrid?'}</button>
        </div>
      </div>

      <div className="detail-head">
        <div className="chips">
          <CategoryChip c={shop.category} />
          {shop.bucketList && <span className="chip bucket">🪣 Bucket list</span>}
          {row.isNew && <span className="chip new">✨ New</span>}
          {shop.source === 'mine' && <span className="chip">Added by you</span>}
        </div>
        <h2>{shop.name}</h2>
        {live?.editorialSummary && <p className="summary">{live.editorialSummary}</p>}
        <StatusChip status={status} />
        <div className="ratings-row">
          {live?.rating != null && (
            <div className="rating-big">
              <b>{live.rating.toFixed(1)}</b><Stars value={live.rating} size={15} />
              <small>{live.ratingCount?.toLocaleString()} Google ratings</small>
            </div>
          )}
          {live?.rating == null && shop.listRating != null && (
            <div className="rating-big"><b>{shop.listRating.toFixed(1)}</b><Stars value={shop.listRating} size={15} /><small>from your list</small></div>
          )}
          <div className="rating-big mine">
            <b>{entry.myRating || '–'}</b><Stars value={entry.myRating} size={20} onChange={(v) => updateEntry(shop.id, { myRating: v || undefined })} />
            <small>your rating</small>
          </div>
        </div>
      </div>

      <div className="drive-card" style={{ ['--c' as string]: meta.color }}>
        {h ? (
          <>
            <div className="drive-stats">
              <div><small>Distance</small><b>{formatDistance(drive?.meters ?? row.crowMeters ?? 0, settings.units)}</b><em>{drive ? 'by road' : 'straight line'} · {bearingLabel(h.lat, h.lon, shop.lat, shop.lon)} of home</em></div>
              <div>
                <small>{drive?.trafficSeconds ? 'Now, with traffic' : 'Typical drive'}</small>
                <b className={drive?.trafficSeconds ? (delay > 600 ? 'traffic-heavy' : delay > 180 ? 'traffic-moderate' : 'traffic-light') : ''}>
                  {drive ? formatDuration(drive.trafficSeconds ?? drive.seconds) : '…'}
                </b>
                <em>
                  {drive?.trafficSeconds
                    ? delay > 60 ? `+${formatDuration(delay)} traffic delay` : 'traffic is clear'
                    : hasTrafficKey ? 'tap refresh for live traffic' : 'no traffic data'}
                </em>
              </div>
            </div>
            <div className="drive-actions">
              <a className="btn primary" href={dirUrl} target="_blank" rel="noreferrer">Directions ↗</a>
              <a className="btn" href={appleUrl} target="_blank" rel="noreferrer">Apple Maps</a>
              <button className="btn" onClick={refreshTraffic} disabled={routing}>{routing ? 'Checking…' : '🚦 Refresh'}</button>
            </div>
            {drive?.trafficAt && <small className="fine">Live traffic via {drive.trafficProvider === 'google' ? 'Google' : 'TomTom'} · {new Date(drive.trafficAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>}
          </>
        ) : (
          <p>Set your home address in <b>Settings</b> to see distance, drive time and live traffic.</p>
        )}
      </div>

      <nav className="tabs" role="tablist">
        {(['overview', 'reviews', 'menu', ...(website ? ['site'] : []), 'mine'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {{ overview: 'Overview', reviews: `Reviews${live?.reviews.length ? ` (${live.reviews.length})` : ''}`, menu: 'Menu', site: 'Website', mine: 'My notes' }[t]}
          </button>
        ))}
      </nav>

      <div className="tab-body">
        {tab === 'overview' && (
          <>
            {status.week && (
              <section>
                <h4>Hours <small>{status.source === 'google' ? 'live from Google' : status.source === 'osm' ? 'from OpenStreetMap' : ''}</small></h4>
                <ul className="week">
                  {status.week.map((d) => {
                    const [day, ...rest] = d.split(': ')
                    const today = new Date().toLocaleDateString('en-US', { weekday: 'long' }) === day
                    return <li key={d} className={today ? 'today' : ''}><span>{day}</span><span>{rest.join(': ')}</span></li>
                  })}
                </ul>
              </section>
            )}
            <section className="facts">
              {shop.address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.name + ' ' + shop.address)}`} target="_blank" rel="noreferrer">📍 {shop.address}</a>}
              {(live?.phone || shop.phone) && <a href={`tel:${live?.phone || shop.phone}`}>📞 {live?.phone || shop.phone}</a>}
              {(live?.website || shop.website) && <a href={live?.website || shop.website!} target="_blank" rel="noreferrer">🌐 {(live?.website || shop.website)!.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
              <a href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${shop.lat},${shop.lon}`} target="_blank" rel="noreferrer">👀 Street View</a>
              <button className="link" onClick={() => window.dispatchEvent(new CustomEvent('acm:fly', { detail: shop }))}>🗺️ Zoom map here</button>
            </section>
            {(live?.amenities.length || shop.wifi || shop.outdoorSeating || shop.driveThrough) ? (
              <section>
                <h4>Good to know</h4>
                <div className="chips">
                  {shop.wifi && <span className="chip">📶 Wi-Fi</span>}
                  {shop.driveThrough && <span className="chip">🚘 Drive-through</span>}
                  {shop.outdoorSeating && !live?.amenities.includes('Outdoor seating') && <span className="chip">🌳 Outdoor seating</span>}
                  {live?.amenities.map((a) => <span key={a} className="chip">{a}</span>)}
                </div>
              </section>
            ) : null}
            {!settings.googleKey && (
              <p className="hint">Add a Google Maps key in Settings to pull live photos, Google ratings, review text and live hours for every shop.</p>
            )}
          </>
        )}

        {tab === 'reviews' && (
          <>
            <section className="my-review">
              <h4>Your review</h4>
              <Stars value={entry.myRating} size={26} onChange={(v) => updateEntry(shop.id, { myRating: v || undefined })} />
              <AutoText
                value={entry.review ?? ''}
                placeholder="What did you order? How was the vibe, the espresso, the parking?"
                onSave={(v) => updateEntry(shop.id, { review: v })}
              />
            </section>
            {live?.reviews.length ? (
              <section>
                <h4>Latest on Google <small>live</small></h4>
                <ul className="reviews">
                  {live.reviews.map((r, i) => (
                    <li key={i}>
                      <div className="rev-head">
                        {r.authorPhoto ? <img src={r.authorPhoto} alt="" referrerPolicy="no-referrer" /> : <span className="avatar">{r.author[0]}</span>}
                        <div><b>{r.author}</b><small>{r.when}</small></div>
                        <Stars value={r.rating} size={13} />
                      </div>
                      <p>{r.text}</p>
                      {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="fine">View on Google ↗</a>}
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <p className="hint">{settings.googleKey ? 'Loading Google reviews…' : 'Add a Google key in Settings to load live review text here.'}</p>
            )}
            <section>
              <h4>Read more reviews</h4>
              <div className="source-grid">
                {reviewLinks(shop).map((l) => (
                  <a key={l.label} href={l.url} target="_blank" rel="noreferrer" style={{ ['--c' as string]: l.color }}>{l.label} ↗</a>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === 'menu' && (
          <>
            {live?.serves.length ? (
              <section>
                <h4>On the menu <small>live from Google</small></h4>
                <div className="chips">{live.serves.map((s) => <span key={s} className="chip menu">{s}</span>)}</div>
              </section>
            ) : null}
            {shop.cuisine && (
              <section><h4>Specialties</h4><div className="chips">{shop.cuisine.split(';').map((c) => <span key={c} className="chip menu">{c.replace(/_/g, ' ')}</span>)}</div></section>
            )}
            <section>
              <h4>Full menu</h4>
              <p className="fine">Menus change often, so these open the shop's own current menu.</p>
              <div className="source-grid">
                {menuLinks(shop, live?.website).map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label} ↗</a>)}
              </div>
            </section>
          </>
        )}

        {tab === 'site' && website && (
          <section className="site-tab">
            <div className="site-bar">
              <span className="site-host">{new URL(siteUrl(website)).hostname.replace(/^www\./, '')}</span>
              <a className="btn primary" href={siteUrl(website)} target="_blank" rel="noreferrer">Open full site ↗</a>
            </div>
            {preview?.frame ? (
              <iframe
                key={website}
                className="site-frame"
                src={siteUrl(website)}
                title={`${shop.name} website`}
                loading="lazy"
                referrerPolicy="no-referrer"
                sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms"
              />
            ) : (
              <div className="site-blocked">
                {preview?.image && <img src={preview.image} alt="" referrerPolicy="no-referrer" />}
                <p>{preview ? 'This shop\'s website doesn\'t allow being shown inside another site.' : 'This website hasn\'t been checked yet.'} Use <b>Open full site</b> to see it in a new tab.</p>
              </div>
            )}
          </section>
        )}

        {tab === 'mine' && (
          <>
            <section>
              <h4>Private notes</h4>
              <AutoText value={entry.notes ?? ''} placeholder="Anything: best seat, barista's name, wifi password, what to try next…" onSave={(v) => updateEntry(shop.id, { notes: v })} />
            </section>
            <section>
              <h4>Tags</h4>
              <TagEditor tags={entry.tags ?? []} onChange={(tags) => updateEntry(shop.id, { tags })} />
            </section>
            <section className="visit-row">
              <label><input type="checkbox" checked={!!entry.visited} onChange={(e) => updateEntry(shop.id, { visited: e.target.checked, visitedOn: e.target.checked ? entry.visitedOn ?? new Date().toISOString().slice(0, 10) : entry.visitedOn })} /> Visited</label>
              <input type="date" value={entry.visitedOn ?? ''} onChange={(e) => updateEntry(shop.id, { visitedOn: e.target.value, visited: true })} />
            </section>
            <section className="visit-row">
              <label><input type="checkbox" checked={!!entry.together} onChange={(e) => updateEntry(shop.id, e.target.checked ? { together: true, visited: true } : { together: false })} /> 👫 Visited with Ingrid</label>
              <label><input type="checkbox" checked={!!entry.filmed} onChange={(e) => updateEntry(shop.id, { filmed: e.target.checked })} /> 🎬 Drink &amp; film</label>
            </section>
            {shop.sheet && <p className="fine">Checkboxes start from your bucket-list spreadsheet; changes here are saved in this browser.</p>}
            {entry.updatedAt && <p className="fine">Saved on this device · {new Date(entry.updatedAt).toLocaleString()}</p>}
            {shop.source === 'mine' && <button className="btn danger" onClick={() => { app.removeMyShop(shop.id); select(null) }}>Remove this spot</button>}
          </>
        )}
        <p className="fine data-src">
          Data: {shop.bucketList ? 'your bucket list' : shop.source === 'osm' ? 'OpenStreetMap' : shop.source === 'google' ? 'Google Places' : 'you'}
          {shop.alsoIn?.length ? ' + OpenStreetMap' : ''}{live ? ` · Google live data ${new Date(live.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}
          {settings.googleKey && <> · <button className="link" onClick={() => loadLive(shop, true)}>refresh</button></>}
        </p>
      </div>
    </aside>
  )
}

function AutoText({ value, onSave, placeholder }: { value: string; onSave: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState(value)
  const [saved, setSaved] = useState(false)
  useEffect(() => setV(value), [value])
  useEffect(() => {
    if (v === value) return
    const t = setTimeout(() => { onSave(v); setSaved(true); setTimeout(() => setSaved(false), 1400) }, 500)
    return () => clearTimeout(t)
  }, [v]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="autotext">
      <textarea value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} rows={5} />
      <span className={`saved ${saved ? 'show' : ''}`}>Saved ✓</span>
    </div>
  )
}

function TagEditor({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [draft, setDraft] = useState('')
  const suggestions = ['work-friendly', 'date spot', 'patio', 'great pastries', 'dog friendly', 'late night', 'cold brew', 'pour-over']
  const add = (t: string) => { const x = t.trim(); if (x && !tags.includes(x)) onChange([...tags, x]); setDraft('') }
  return (
    <div className="tags">
      {tags.map((t) => <button key={t} className="chip tag" onClick={() => onChange(tags.filter((x) => x !== t))}>#{t} ✕</button>)}
      <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(draft)} placeholder="Add tag + Enter" />
      <div className="tag-sugg">{suggestions.filter((s) => !tags.includes(s)).map((s) => <button key={s} className="chip ghost" onClick={() => add(s)}>+ {s}</button>)}</div>
    </div>
  )
}
