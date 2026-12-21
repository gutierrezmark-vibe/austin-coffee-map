import { memo } from 'react'
import { useApp } from '../store'
import type { Row } from '../useShopList'
import { CategoryChip, DriveLine, ShopArt, Stars, StatusChip } from './bits'

export function ListView({ rows, grid }: { rows: Row[]; grid?: boolean }) {
  const { selectedId } = useApp()
  if (!rows.length)
    return (
      <div className="empty">
        <div className="empty-emoji">🫗</div>
        <h3>No spots match</h3>
        <p>Try clearing a filter or searching for something else.</p>
      </div>
    )
  return (
    <div className={`list ${grid ? 'grid' : ''}`}>
      {rows.map((r, i) => <Card key={r.shop.id} row={r} index={i} selected={selectedId === r.shop.id} />)}
    </div>
  )
}

const Card = memo(function Card({ row, selected, index }: { row: Row; selected: boolean; index: number }) {
  const { select, updateEntry, settings, setHoverId } = useApp()
  const { shop, entry, live, status } = row
  const photo = live?.photos[0]?.url
  return (
    <article
      className={`card ${selected ? 'selected' : ''}`}
      onClick={() => select(shop.id)}
      onMouseEnter={() => setHoverId(shop.id)}
      onMouseLeave={() => setHoverId(null)}
      style={{ ['--i' as string]: Math.min(index, 12) }}
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && select(shop.id)}
    >
      <div className="card-media">
        {photo ? <img src={photo} alt="" loading="lazy" /> : <ShopArt shop={shop} />}
        {row.isNew && <span className="badge-new">NEW</span>}
        {shop.bucketList && <span className="badge-bucket" title="On your bucket list">🪣</span>}
      </div>
      <div className="card-body">
        <div className="card-top">
          <h3>{shop.name}</h3>
          <button
            className={`icon-btn heart ${entry.favorite ? 'on' : ''}`}
            aria-label={entry.favorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={(e) => { e.stopPropagation(); updateEntry(shop.id, { favorite: !entry.favorite }) }}
          >{entry.favorite ? '♥' : '♡'}</button>
        </div>
        {shop.address && <p className="card-addr">{shop.address.split(',')[0]}</p>}
        <div className="card-meta">
          <CategoryChip c={shop.category} />
          <StatusChip status={status} compact />
        </div>
        <div className="card-meta">
          {row.rating != null && (
            <span className="rating" title={live?.rating ? `Google · ${live.ratingCount} ratings` : 'Rating from your spreadsheet'}>
              <Stars value={row.rating} size={13} /> {row.rating.toFixed(1)}
              {live?.ratingCount ? <small>({live.ratingCount.toLocaleString()})</small> : null}
            </span>
          )}
          {entry.myRating ? <span className="mine">You: {'★'.repeat(entry.myRating)}</span> : null}
          {entry.visited && <span className="visited-tag">✓ Visited</span>}
          {entry.together && <span className="together-tag">👫 w/ Ingrid</span>}
          {entry.filmed && <span className="filmed-tag">🎬 Filmed</span>}
        </div>
        <DriveLine drive={row.drive} crow={row.crowMeters} units={settings.units} />
        {entry.notes && <p className="card-notes">📝 {entry.notes}</p>}
      </div>
    </article>
  )
})
