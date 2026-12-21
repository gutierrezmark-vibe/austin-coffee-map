export type Category = 'local' | 'local-chain' | 'bakery' | 'in-store' | 'truck' | 'chain' | 'tea'

export interface Shop {
  id: string
  name: string
  category: Category
  address: string | null
  website?: string | null
  menuUrl?: string | null
  phone?: string | null
  openingHours?: string | null // OSM opening_hours syntax
  cuisine?: string | null
  brand?: string | null
  instagram?: string | null
  outdoorSeating?: boolean
  wifi?: boolean
  driveThrough?: boolean
  hours24?: boolean
  listRating?: number | null // rating recorded in the bucket-list spreadsheet
  lat: number
  lon: number
  bucketList?: boolean
  source: 'bucket-list' | 'osm' | 'google' | 'mine'
  googlePlaceId?: string
  firstSeen?: string // ISO date this place first appeared in the data
  alsoIn?: string[] // ids of duplicates merged into this one
  sheet?: { visited?: boolean; together?: boolean; filmed?: boolean } // checkboxes from the bucket-list spreadsheet
}

export interface UserEntry {
  favorite?: boolean
  visited?: boolean
  visitedOn?: string
  together?: boolean // visited with Ingrid
  filmed?: boolean // drink & film done
  myRating?: number // 1-5
  review?: string
  notes?: string
  tags?: string[]
  updatedAt?: number
}

export interface GoogleReview {
  author: string
  authorPhoto?: string
  rating: number
  text: string
  when: string
  url?: string
}

export interface LivePlace {
  placeId: string
  fetchedAt: number
  name?: string
  rating?: number
  ratingCount?: number
  priceLevel?: string
  openNow?: boolean
  weekdayText?: string[]
  nextCloseTime?: string
  nextOpenTime?: string
  businessStatus?: string
  photos: { url: string; attribution?: string }[]
  reviews: GoogleReview[]
  editorialSummary?: string
  website?: string
  mapsUrl?: string
  phone?: string
  serves: string[]
  amenities: string[]
}

export interface DriveInfo {
  meters: number
  seconds: number // free-flow
  trafficSeconds?: number // live traffic estimate
  trafficProvider?: 'google' | 'tomtom'
  trafficAt?: number
  geometry?: [number, number][]
}

export interface Settings {
  home?: { label: string; lat: number; lon: number }
  googleKey?: string
  tomtomKey?: string
  theme: 'dark' | 'light'
  mapStyle: 'liberty' | 'bright' | 'positron' | 'dark'
  units: 'mi' | 'km'
  vault?: string // shared-notes id derived from the passphrase (the phrase itself is never stored)
}

export type View = 'map' | 'split' | 'list'
export type SortKey = 'distance' | 'drive' | 'rating' | 'name' | 'newest'
