# ☕ Austin Brew Atlas

Every coffee shop, café, coffee cart and coffee truck in Austin on one fast, colorful, live map, with a 117-shop bucket list built in.

**Live app:** https://gutierrezmark-vibe.github.io/austin-coffee-map/

## What it does

- **Map, Split and List views.** Scroll, drag, pinch-to-zoom, tilt into 3D, or hit **Bird's-eye** to see every shop and your home at once. Heatmap mode shows Austin's coffee density.
- **Every shop.** The bucket list (117 places from the spreadsheet) plus ~350 more from OpenStreetMap, de-duplicated. Add your own with **✨ → Add a spot**.
- **New shops appear on their own.** A GitHub Action re-scans OpenStreetMap every morning and stamps new places with a first-seen date (✨ NEW badge). In the app you can also scan OpenStreetMap live, or sweep Google Places with your key.
- **Distance and drive time from home.** Set your home once (stored only in your browser). Road distance and drive time to every shop, distance rings, and a route line to whichever shop you open.
- **Live traffic.** With a Google or TomTom key, drive times use live traffic, and a TomTom key adds a live traffic layer on the map.
- **Live hours.** "Open now / Closing soon / Closed" for each shop, from Google (live) or OpenStreetMap hours.
- **Live photos, ratings and reviews** from Google Places, plus one-tap links to Yelp, Austin Chronicle, Eater Austin, Reddit r/Austin, Instagram and TripAdvisor.
- **Menus:** what each place serves (Google) and links to the shop's current menu.
- **Your stuff:** ⭐ ratings, written reviews, ♥ favorites, visited dates, private notes and #tags, all searchable. Saved automatically in your browser (IndexedDB); export/import a backup in Settings.

## Turning on the live data

The app works with no keys at all, using free open data. For everything live, open **⚙️ Settings** and paste:

| Key | Unlocks | Where |
| --- | --- | --- |
| Google Maps Platform | photos, ratings, review text, live hours, live-traffic drive times, Google new-shop sweep | console.cloud.google.com → enable **Places API (New)** + **Routes API** → Credentials → API key. Restrict it to this site's URL. |
| TomTom (optional) | live traffic overlay on the map, traffic drive times | developer.tomtom.com → free key |

Keys are stored only in your browser, never in this repo.

## Privacy

Your home address, keys, reviews and notes never leave your browser except to geocode the address (OpenStreetMap Nominatim) and to call the map/data APIs above. Nothing personal is committed to this repository.

## Develop

```bash
npm install
npm run dev
node scripts/fetch-osm.mjs   # refresh OpenStreetMap data
```

Built with React 19, TypeScript, Vite, MapLibre GL, OpenFreeMap tiles, OpenStreetMap/Overpass, OSRM, opening_hours.js, Fuse.js and idb-keyval. Map data © OpenStreetMap contributors.
