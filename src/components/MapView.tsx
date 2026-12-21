import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl'
import type { FeatureCollection, Point } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useApp } from '../store'
import type { Row } from '../useShopList'
import { CATEGORY_META } from '../lib/data'
import { AUSTIN_CENTER, circle, formatDistance } from '../lib/geo'
import { bestRoute } from '../lib/routing'

maplibregl.setWorkerUrl(workerUrl)

const STYLES = {
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  bright: 'https://tiles.openfreemap.org/styles/bright',
  positron: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}

const colorExpr = ['match', ['get', 'category'], ...Object.entries(CATEGORY_META).flatMap(([k, v]) => [k, v.color]), '#ff8a3d'] as unknown as maplibregl.ExpressionSpecification

function toGeoJSON(rows: Row[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: rows.map((r) => ({
      type: 'Feature',
      id: undefined,
      properties: {
        id: r.shop.id,
        name: r.shop.name,
        category: r.shop.category,
        fav: !!r.entry.favorite,
        visited: !!r.entry.visited,
        together: !!r.entry.together,
        bucket: !!r.shop.bucketList,
        open: r.status.state === 'open' || r.status.state === 'closing',
        isNew: r.isNew,
      },
      geometry: { type: 'Point', coordinates: [r.shop.lon, r.shop.lat] },
    })),
  }
}

export function MapView({ rows }: { rows: Row[] }) {
  const app = useApp()
  const { settings, selectedId, select, byId, setHoverId, mergeDrive, drive } = app
  const el = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MLMap | null>(null)
  const homeMarker = useRef<maplibregl.Marker | null>(null)
  const popup = useRef<maplibregl.Popup | null>(null)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const [styleTick, setStyleTick] = useState(0)
  const [mode, setMode] = useState<'dots' | 'heat'>('dots')
  const [traffic, setTraffic] = useState(false)
  const [is3d, setIs3d] = useState(false)

  // Create map once
  useEffect(() => {
    const map = new maplibregl.Map({
      container: el.current!,
      style: STYLES[settings.mapStyle] ?? STYLES.liberty,
      center: settings.home ? [settings.home.lon, settings.home.lat] : AUSTIN_CENTER,
      zoom: 10.4,
      attributionControl: { compact: true },
      cooperativeGestures: false,
      maxPitch: 75,
    })
    mapRef.current = map
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'bottom-right')
    map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), 'bottom-right')
    map.addControl(new maplibregl.FullscreenControl(), 'bottom-right')
    map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left')
    map.on('style.load', () => setStyleTick((t) => t + 1))
    popup.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'hover-pop' })
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(el.current!)
    return () => { ro.disconnect(); map.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Style switch (the map was created with the current style, so skip the first run:
  // reloading it right away raced with our layer setup and left the page blank)
  const shownStyle = useRef(settings.mapStyle)
  useEffect(() => {
    if (shownStyle.current === settings.mapStyle) return
    shownStyle.current = settings.mapStyle
    mapRef.current?.setStyle(STYLES[settings.mapStyle] ?? STYLES.liberty)
  }, [settings.mapStyle])

  // (Re)build our layers whenever the base style loads
  useEffect(() => {
    const map = mapRef.current
    if (!map || !styleTick) return
    const font = ['Noto Sans Bold']
    if (!map.style?._loaded) { map.once('style.load', () => setStyleTick((t) => t + 1)); return }
    if (!map.getSource('shops')) {
      map.addSource('shops', { type: 'geojson', data: toGeoJSON(rowsRef.current) })
      map.addSource('rings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })

      map.addLayer({ id: 'rings-fill', type: 'fill', source: 'rings', paint: { 'fill-color': '#ff3d8b', 'fill-opacity': ['get', 'op'] } })
      map.addLayer({ id: 'rings-line', type: 'line', source: 'rings', paint: { 'line-color': '#ff3d8b', 'line-width': 1.2, 'line-dasharray': [2, 2], 'line-opacity': 0.6 } })
      map.addLayer({ id: 'rings-label', type: 'symbol', source: 'rings', layout: { 'symbol-placement': 'line', 'text-field': ['get', 'label'], 'text-font': font, 'text-size': 11 }, paint: { 'text-color': '#ff3d8b', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } })

      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 9, 'line-opacity': 0.9 } })
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7c3aed', 'line-width': 5 } })

      map.addLayer({
        id: 'shops-heat', type: 'heatmap', source: 'shops', layout: { visibility: 'none' },
        paint: {
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 14, 14, 30],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 14, 2],
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, '#7c3aed', 0.45, '#ff3d8b', 0.7, '#ff8a3d', 1, '#ffe14d'],
          'heatmap-opacity': 0.85,
        },
      })
      map.addLayer({
        id: 'shops-glow', type: 'circle', source: 'shops',
        filter: ['any', ['get', 'fav'], ['get', 'isNew']],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 8, 15, 20],
          'circle-color': ['case', ['get', 'fav'], '#ff3d8b', '#ffe14d'],
          'circle-opacity': 0.25,
          'circle-blur': 0.6,
        },
      })
      map.addLayer({
        id: 'shops-dot', type: 'circle', source: 'shops',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['case', ['get', 'bucket'], 4.5, 3], 13, ['case', ['get', 'bucket'], 8, 6], 16, 12],
          'circle-color': colorExpr,
          'circle-stroke-color': ['case', ['get', 'fav'], '#ff3d8b', ['get', 'together'], '#a855f7', ['get', 'visited'], '#10b981', '#ffffff'],
          'circle-stroke-width': ['case', ['get', 'fav'], 3, ['get', 'together'], 3, ['get', 'visited'], 2.5, 1.5],
          'circle-opacity': ['case', ['get', 'open'], 1, 0.62],
        },
      })
      map.addLayer({
        id: 'shops-selected', type: 'circle', source: 'shops', filter: ['==', ['get', 'id'], ''],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 10, 16, 18], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#7c3aed', 'circle-stroke-width': 4 },
      })
      map.addLayer({
        id: 'shops-label', type: 'symbol', source: 'shops', minzoom: 13.2,
        layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true },
        paint: { 'text-color': '#1f1235', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
      })

      for (const layer of ['shops-dot', 'shops-label']) {
        map.on('click', layer, (e) => { const id = e.features?.[0]?.properties?.id; if (id) select(id) })
        map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = ''; popup.current?.remove(); setHoverId(null) })
      }
      map.on('mousemove', 'shops-dot', (e) => {
        const f = e.features?.[0]
        if (!f) return
        const p = f.properties as { id: string; name: string; category: keyof typeof CATEGORY_META }
        setHoverId(p.id)
        const meta = CATEGORY_META[p.category]
        popup.current!
          .setLngLat((f.geometry as Point).coordinates as [number, number])
          .setHTML(`<div class="hp"><span class="hp-dot" style="background:${meta.color}"></span><b></b><small>${meta.emoji} ${meta.label}</small></div>`)
          .addTo(map)
        popup.current!.getElement().querySelector('b')!.textContent = p.name
      })
    }
    // re-apply things that live outside sources
    applyMode(map, mode)
    applyTraffic(map, traffic, settings.tomtomKey)
    setRings()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleTick])

  // Data updates
  useEffect(() => {
    const src = mapRef.current?.getSource('shops') as GeoJSONSource | undefined
    src?.setData(toGeoJSON(rows))
  }, [rows, styleTick])

  // Home marker + distance rings
  function setRings() {
    const map = mapRef.current
    const src = map?.getSource('rings') as GeoJSONSource | undefined
    if (!map || !src) return
    const h = settings.home
    if (!h) { src.setData({ type: 'FeatureCollection', features: [] }); return }
    const mi = settings.units === 'mi'
    const steps = mi ? [2, 5, 10, 20] : [3, 8, 16, 32]
    src.setData({
      type: 'FeatureCollection',
      features: steps.map((n, i) => ({
        type: 'Feature',
        properties: { label: `${n} ${mi ? 'mi' : 'km'} from home`, op: 0.05 - i * 0.01 },
        geometry: { type: 'Polygon', coordinates: [circle(h.lon, h.lat, n * (mi ? 1609.344 : 1000))] },
      })),
    })
  }
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    homeMarker.current?.remove()
    homeMarker.current = null
    if (settings.home) {
      const div = document.createElement('div')
      div.className = 'home-marker'
      div.innerHTML = '<span class="home-pulse"></span><span class="home-core">🏠</span>'
      div.title = 'Home'
      homeMarker.current = new maplibregl.Marker({ element: div }).setLngLat([settings.home.lon, settings.home.lat]).addTo(map)
    }
    setRings()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.home?.lat, settings.home?.lon, settings.units, styleTick])

  // Selection: highlight, fly, route
  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.getLayer('shops-selected')) return
    map.setFilter('shops-selected', ['==', ['get', 'id'], selectedId ?? ''])
    const routeSrc = map.getSource('route') as GeoJSONSource
    routeSrc.setData({ type: 'FeatureCollection', features: [] })
    if (!selectedId) return
    const shop = byId.get(selectedId)
    if (!shop) return
    const h = settings.home
    if (!h) { map.flyTo({ center: [shop.lon, shop.lat], zoom: Math.max(map.getZoom(), 14.5), speed: 1.4 }); return }
    let cancelled = false
    const pad = window.innerWidth > 760 ? { top: 90, bottom: 60, left: 60, right: app.view === 'map' ? 500 : 60 } : { top: 80, bottom: window.innerHeight * 0.55, left: 40, right: 40 }
    map.fitBounds(new maplibregl.LngLatBounds([h.lon, h.lat], [h.lon, h.lat]).extend([shop.lon, shop.lat]), { padding: pad, maxZoom: 15, duration: 900 })
    ;(async () => {
      const cached = drive[shop.id]
      const fresh = cached?.geometry && (!settings.googleKey && !settings.tomtomKey || (cached.trafficAt && Date.now() - cached.trafficAt < 10 * 60000))
      const r = fresh ? cached : await bestRoute(h, shop, settings)
      if (cancelled || !r) return
      if (!fresh) mergeDrive({ [shop.id]: r })
      if (r.geometry) routeSrc.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.geometry } })
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, styleTick, settings.home?.lat])

  useEffect(() => { if (mapRef.current?.getLayer('shops-heat')) applyMode(mapRef.current, mode) }, [mode])
  useEffect(() => { if (mapRef.current?.isStyleLoaded()) applyTraffic(mapRef.current, traffic, settings.tomtomKey) }, [traffic, settings.tomtomKey])

  // Fly to selected item when the list asks for it
  useEffect(() => {
    const onFly = (e: Event) => {
      const { lon, lat } = (e as CustomEvent).detail
      mapRef.current?.flyTo({ center: [lon, lat], zoom: 15, speed: 1.4 })
    }
    window.addEventListener('acm:fly', onFly)
    return () => window.removeEventListener('acm:fly', onFly)
  }, [])

  function birdsEye() {
    const map = mapRef.current!
    const b = new maplibregl.LngLatBounds()
    for (const r of rowsRef.current) b.extend([r.shop.lon, r.shop.lat])
    if (settings.home) b.extend([settings.home.lon, settings.home.lat])
    if (b.isEmpty()) return
    setIs3d(false)
    map.easeTo({ pitch: 0, bearing: 0, duration: 400 })
    setTimeout(() => map.fitBounds(b, { padding: 50, duration: 1100 }), 420)
  }
  function toggle3d() {
    const map = mapRef.current!
    const next = !is3d
    setIs3d(next)
    map.easeTo({ pitch: next ? 62 : 0, bearing: next ? -24 : 0, zoom: next ? Math.max(map.getZoom(), 14) : map.getZoom(), duration: 1200 })
  }
  function goHome() {
    if (!settings.home) { app.toast('Set your home address in Settings first'); return }
    mapRef.current!.flyTo({ center: [settings.home.lon, settings.home.lat], zoom: 13, speed: 1.3 })
  }

  const nearestCount = settings.home ? rows.filter((r) => (r.crowMeters ?? 1e9) < 8046).length : 0

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <div className="map-tools glass">
        <button onClick={birdsEye} title="Bird's-eye view of every shop and home">🛰️ <span>Bird's-eye</span></button>
        <button onClick={toggle3d} className={is3d ? 'on' : ''} title="Tilt into 3D">🏙️ <span>3D</span></button>
        <button onClick={goHome} title="Center on home">🏠 <span>Home</span></button>
        <button onClick={() => setMode(mode === 'dots' ? 'heat' : 'dots')} className={mode === 'heat' ? 'on' : ''} title="Coffee density heatmap">🔥 <span>Heat</span></button>
        <button
          onClick={() => { if (!settings.tomtomKey) { app.toast('Add a free TomTom key in Settings to see the live traffic overlay'); return } setTraffic(!traffic) }}
          className={traffic ? 'on' : ''} title="Live traffic overlay"
        >🚦 <span>Traffic</span></button>
      </div>
      {settings.home && (
        <div className="map-badge glass">
          <b>{rows.length}</b> spots shown · <b>{nearestCount}</b> within {formatDistance(8046, settings.units)} of home
        </div>
      )}
      <Legend />
    </div>
  )
}

function applyMode(map: MLMap, mode: 'dots' | 'heat') {
  const heat = mode === 'heat'
  map.setLayoutProperty('shops-heat', 'visibility', heat ? 'visible' : 'none')
  for (const l of ['shops-dot', 'shops-glow', 'shops-label']) map.setPaintProperty(l, l === 'shops-label' ? 'text-opacity' : 'circle-opacity', heat ? (l === 'shops-dot' ? 0.35 : 0) : l === 'shops-glow' ? 0.25 : l === 'shops-dot' ? ['case', ['get', 'open'], 1, 0.62] : 1)
}

function applyTraffic(map: MLMap, on: boolean, key?: string) {
  if (map.getLayer('traffic')) map.removeLayer('traffic')
  if (map.getSource('traffic')) map.removeSource('traffic')
  if (!on || !key) return
  map.addSource('traffic', {
    type: 'raster',
    tiles: [`https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}&tileSize=256`],
    tileSize: 256,
    attribution: '© TomTom traffic',
  })
  map.addLayer({ id: 'traffic', type: 'raster', source: 'traffic', paint: { 'raster-opacity': 0.85 } }, map.getLayer('rings-fill') ? 'rings-fill' : undefined)
}

function Legend() {
  const [open, setOpen] = useState(false)
  return (
    <div className={`legend glass ${open ? 'open' : ''}`}>
      <button className="legend-toggle" onClick={() => setOpen(!open)}>{open ? 'Legend ▾' : 'Legend ▸'}</button>
      {open && (
        <ul>
          {Object.entries(CATEGORY_META).map(([k, v]) => (
            <li key={k}><span className="dot" style={{ background: v.color }} />{v.label}</li>
          ))}
          <li><span className="dot ring pink" />Favorite</li>
          <li><span className="dot ring green" />Visited</li>
          <li><span className="dot ring purple" />With Ingrid</li>
          <li><span className="dot faded" />Closed now</li>
        </ul>
      )}
    </div>
  )
}
