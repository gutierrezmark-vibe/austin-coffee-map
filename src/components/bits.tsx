import { useState } from 'react'
import type { HoursStatus } from '../lib/hours'
import type { DriveInfo, Shop } from '../types'
import { CATEGORY_META } from '../lib/data'
import { formatDistance, formatDuration } from '../lib/geo'

export function Stars({ value, onChange, size = 18 }: { value?: number; onChange?: (v: number) => void; size?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value ?? 0
  return (
    <span className={`stars ${onChange ? 'editable' : ''}`} style={{ fontSize: size }} onMouseLeave={() => setHover(null)} role={onChange ? 'radiogroup' : undefined} aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, shown - n + 1))
        return (
          <span
            key={n}
            className="star"
            role={onChange ? 'radio' : undefined}
            aria-checked={onChange ? value === n : undefined}
            onMouseEnter={() => onChange && setHover(n)}
            onClick={(e) => { e.stopPropagation(); onChange?.(value === n ? 0 : n) }}
          >
            <span className="star-bg">★</span>
            <span className="star-fg" style={{ width: `${fill * 100}%` }}>★</span>
          </span>
        )
      })}
    </span>
  )
}

export function StatusChip({ status, compact }: { status: HoursStatus; compact?: boolean }) {
  return (
    <span className={`status status-${status.state}`} title={status.source === 'osm' ? 'Hours from OpenStreetMap' : status.source === 'google' ? 'Live hours from Google' : undefined}>
      <i />
      {status.label}
      {!compact && status.detail && <em> · {status.detail}</em>}
    </span>
  )
}

export function CategoryChip({ c }: { c: Shop['category'] }) {
  const m = CATEGORY_META[c]
  return <span className="cat-chip" style={{ ['--c' as string]: m.color }}>{m.emoji} {m.label}</span>
}

function hash(s: string) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) }

/** Colorful generated cover used until a live photo is available. */
/** A photo that falls back to the generated cover art if it fails to load. */
export function ShopImage({ src, shop, className = '', alt = '' }: { src?: string; shop: Shop; className?: string; alt?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return <ShopArt shop={shop} className={className} />
  return <img className={className} src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
}

export function ShopArt({ shop, className = '' }: { shop: Shop; className?: string }) {
  const h = hash(shop.name)
  const a = h % 360
  const b = (a + 40 + (h % 80)) % 360
  const initials = shop.name.replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return (
    <div className={`art ${className}`} style={{ background: `radial-gradient(120% 120% at 0% 0%, oklch(0.78 0.17 ${a}) 0%, oklch(0.58 0.22 ${b}) 55%, oklch(0.32 0.14 ${(b + 30) % 360}) 100%)` }}>
      <span className="art-emoji">{CATEGORY_META[shop.category].emoji}</span>
      <span className="art-initials">{initials}</span>
    </div>
  )
}

export function DriveLine({ drive, crow, units }: { drive?: DriveInfo; crow?: number; units: 'mi' | 'km' }) {
  if (!drive && crow == null) return null
  const delay = drive?.trafficSeconds && drive.seconds ? drive.trafficSeconds - drive.seconds : 0
  const tone = delay > 600 ? 'heavy' : delay > 180 ? 'moderate' : 'light'
  return (
    <span className="drive">
      <span>🚗 {formatDistance(drive?.meters ?? crow!, units)}</span>
      {drive && (
        <span className={drive.trafficSeconds ? `traffic-${tone}` : ''} title={drive.trafficSeconds ? 'Live traffic estimate' : 'Typical drive time (no traffic data)'}>
          ⏱ {formatDuration(drive.trafficSeconds ?? drive.seconds)}{drive.trafficSeconds ? ' live' : ''}
        </span>
      )}
    </span>
  )
}
