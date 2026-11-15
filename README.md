# geomat

A historical-geography atlas of Central Europe. One map, eight periods between
1450 and 1980, and a claim about each: that political geography and the shape of
the world-economy are the same argument seen twice.

Every period tells you what its data *is* — surveyed for that year, standing in
for a neighbouring one, or missing entirely.

![geomat](docs/demo.jpg)

> The screenshot above is from the earlier Vite prototype. Run `pnpm dev` for
> the current build.

## Why it exists

Historical atlases usually ask you to trust them. This one doesn't: it fetches
its geometry from an API at the edge that reports how many features it sent, how
many bytes crossed the wire, and which survey they came from. Where a boundary
is a proxy for a year we don't have, the map says so instead of drawing a
convincing lie.

The current set has one real finding baked into it: `1980.geojson` in this
repository is **byte-identical to `1960.geojson`**. Rather than delete one and
pretend, the Cold War period is labelled a proxy and a build step keeps telling
the truth about it.

## How it works

```
Astro 7 (prerendered pages)  ──►  Cloudflare Worker  ──►  ASSETS binding
   /                            /api/atlas                 public/data/*.geojson
   /period/1914                 /api/period/:year
                                /api/geo/*   ← bbox + precision transforms
```

- **Pages are prerendered.** `/` and `/period/<year>` are static HTML, so the
  narrative is crawlable and each period is a shareable URL.
- **Geometry is not.** It comes from `/api/geo/...` at request time, where the
  Worker cuts it to the viewport and rounds coordinates before it goes on the
  wire. Panning the map refetches a smaller cut of the same file.
- **The browser holds one period at a time.** Scrubbing the timeline aborts the
  in-flight request and asks for the next period's geometry, so a fast scrub
  never renders an out-of-order frame.

### The API

| Endpoint | What it returns |
| --- | --- |
| `GET /api/atlas` | Index of periods, each with provenance and its measured file facts. Edge-cached one day. |
| `GET /api/period/:year` | One period: label, summary, provenance, and the geometry URLs to fetch. |
| `GET /api/geo/<layer>/<year>.geojson` | Geometry, transformed. `?decimals=0..6` rounds coordinates, `?bbox=w,s,e,n` keeps only intersecting features. |

Transform parameters participate in a weak `ETag` derived from the source file's
SHA-256, so a repeat request revalidates to a `304` and a different precision is
cached as a different representation.

Measured on the real 1914 boundaries (177 features, 1.47 MB):

```bash
# whole world, 3 decimal places (~110 m)
curl -s "https://geomat.example/api/geo/boundaries/1914.geojson?decimals=3" | wc -c
#   → 621,976 bytes

# Central Europe only, 2 decimal places (~1.1 km)
curl -s "https://geomat.example/api/geo/boundaries/1914.geojson?decimals=2&bbox=5,44,23,52" | wc -c
#   → 86,162 bytes, 13 of 177 features
```

## Provenance

`scripts/atlas-manifest.mjs` measures every data file at build time — feature
count, byte size, SHA-256, bounding box — and fails the build if the historical
model names a file that isn't there. It also detects identical files. The UI
renders whatever it measures, so the badges cannot drift from the data.

| Period | Borders | Standing in for |
| --- | --- | --- |
| 1450 Late Feudalism | surveyed | — |
| 1550 Early Modern | proxy | 1450 |
| 1700 Mercantile | proxy | 1650 |
| 1800 Early Industrial | proxy | 1815 |
| 1870 High Industrial | proxy | 1880 |
| 1914 High Imperialism | surveyed | — |
| 1938 Interwar | surveyed | — |
| 1980 Cold War | proxy | 1960 (identical file) |

## Layout

```
src/
  lib/periods.ts            the historical model: years, provenance, claims
  lib/atlas-data.ts         joins the model to measured file facts
  lib/api.ts                the edge transforms and their response headers
  lib/lenses.ts             basemaps and overlays
  scripts/atlas.ts          the map island (MapLibre GL)
  pages/                    /, /period/[year], /api/*
  components/               reader, timeline, lens controls, provenance badge
  content/periods/*.md      the prose, one file per period
scripts/atlas-manifest.mjs  measures public/data, writes src/generated/
scripts/*.py                the original Python data pipeline
public/data/                GeoJSON by layer and year
```

## Development

```bash
pnpm install
pnpm dev      # http://localhost:4321 — Astro dev, with /api/* running in workerd
pnpm check    # astro check across .astro, .ts and content
pnpm test     # vitest — the edge transform contract
pnpm build    # prerender pages + worker bundle into dist/
pnpm preview  # build, then wrangler dev against the real bundle
```

## Deployment

Static assets plus one Worker, on Cloudflare's free tier.

```bash
pnpm build
pnpm exec wrangler deploy          # → geomat.<account>.workers.dev
```

`wrangler.jsonc` deliberately sets no `main` or `assets`; `@astrojs/cloudflare`
generates both at build time. Once the draft is right, attach the portfolio
subdomain:

```jsonc
"routes": [{ "pattern": "geomat.vb4r.com", "custom_domain": true }]
```

## Status

Working: timeline, three basemaps, boundary/capital/relief overlays, viewport-
driven geometry, hover and click inspection, URL state, mobile layout, and the
edge API with tests.

Not yet done: the narratives are one paragraph each; capitals before 1870 are
proxies; the `three`-based globe experiment was removed rather than left as dead
code; there is no historical ethnic or linguistic overlay.

## Data

- Boundaries: CShapes 2.0 and EurAtlas/GEODATA world-1500, normalised to one schema.
- Basemaps: [OpenFreeMap](https://openfreemap.org) (Liberty, Positron, Dark) via
  MapLibre GL; OpenMapTiles data © OpenStreetMap contributors.
- Relief: Mapzen terrarium elevation tiles on AWS Open Data.
- Capital index: World Bank `NY.GDP.MKTP.CD`, synthesised by `scripts/synthesize.py`
  into the weights this atlas displays.
