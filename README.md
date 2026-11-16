# geomat

Historical borders over time, on a map, with their sources attached.

**geomat** is a small atlas of Central Europe between 1450 and 1980. Pick a
period, see who claimed what, and read what I think it means. Every period
states whether its borders are a survey of that year or a neighbouring year
standing in for it.

![geomat at 1980 — borders and the one GDP observation](docs/demo.png)

## What this is, and what it isn't

**It is** an exercise in reading historical geography through a world-systems
lens, built as a real application: prerendered pages, an edge API that cuts
geometry to the viewport, and a provenance layer that would rather admit a gap
than draw a convincing line.

**It isn't** a scholarly dataset. The borders come from published sources
(CShapes, EurAtlas). **Six of the eight periods show a proxy** — a neighbouring
survey standing in for the year you selected — and the interface says so, in the
panel and on the badge, instead of quietly drawing it.

The one economic layer is World Bank GDP for 1980, drawn as GDP: a dollar figure
at market exchange rates. It is *not* capital, accumulation, or extraction —
this atlas has no measurement of those, so it stops implying it has. The other
seven periods carry no economic layer at all, and the control says why.

**Nothing on the page is written by the atlas.** Each period names a few public
articles; the page is composed from their summaries at build time, and every
card links the Wikipedia revision it was quoted from. Selection is the editorial
act — the sentences belong to their authors, under CC BY-SA 4.0.

## The one thing worth knowing

`1980.geojson` in this repository is **byte-identical to `1960.geojson`** — the
Cold War period was showing 1960 borders. Rather than delete one and move on,
the build step hashes every data file and reports duplicates, so the Cold War
period now carries a `proxy · same file as 1960` badge and the claim stays
auditable.

## How it works

```
Astro 7 (prerendered pages)  ──►  Cloudflare Worker  ──►  ASSETS binding
   /                            /api/atlas                 public/data/*.geojson
   /period/1914                 /api/period/:year
                                /api/geo/*   ← bbox + precision transforms
```

- **Pages are prerendered.** `/` and `/period/<year>` are static HTML, so the
  text is crawlable and each period is a shareable URL.
- **Geometry is not.** It arrives from `/api/geo/...` at request time, where the
  Worker cuts it to the viewport and rounds coordinates before it goes on the
  wire. Panning the map refetches a smaller cut of the same file.
- **The browser holds one period at a time.** Scrubbing the timeline aborts the
  in-flight request, so a fast scrub never paints an out-of-order frame.

### The API

| Endpoint | Returns |
| --- | --- |
| `GET /api/atlas` | Index of periods with provenance and measured file facts. Edge-cached one day. |
| `GET /api/period/:year` | One period: label, summary, provenance, geometry URLs. |
| `GET /api/geo/<layer>/<year>.geojson` | Geometry, transformed. `?decimals=0..6` rounds coordinates; `?bbox=w,s,e,n` keeps only intersecting features. |

Transform parameters participate in a weak `ETag` derived from the source file's
SHA-256, so a repeat request revalidates to `304` and a different precision caches
as a different representation.

Measured on the real 1914 boundaries (177 features, 1.47 MB):

```bash
# whole world, 3 decimal places (~110 m)
curl -s ".../api/geo/boundaries/1914.geojson?decimals=3" | wc -c
#   → 621,976 bytes

# Central Europe, 2 decimal places (~1.1 km)
curl -s ".../api/geo/boundaries/1914.geojson?decimals=2&bbox=5,44,23,52" | wc -c
#   → 86,162 bytes — 13 of 177 features
```

## Composed, not authored

`src/lib/atoms.ts` is the whole editorial act: a list of article titles per
period, each with the clause saying why it is there. `scripts/fetch-atoms.mjs`
resolves them against the Wikipedia REST API and writes
`src/generated/atoms.json` with the extract, the revision id, that revision's
timestamp, and the licence. A build that cannot reach the network still renders
from the committed snapshot, and a refresh shows up as a diff you can read.

`GET /api/atom/<id>` serves one atom, `ETag`ed by revision, so a caller holding
revision 1384663497 revalidates to a `304` instead of refetching unchanged text.

`scripts/fetch_capital.py` is the only economic source: it asks the World Bank
for one indicator (`NY.GDP.MKTP.CD`) for the years the atlas actually shows. It
also emits a 0–10 log scale used to size the points, named `gdp_index` and
documented as a display scale — the field used to be called `economic_weight`,
which was the lie.

## Provenance

`scripts/atlas-manifest.mjs` runs before every build. It measures each data file
(feature count, bytes, SHA-256, bounding box), fails the build if the model names
a file that isn't there, and flags identical files. The UI renders what it
measures, so badges cannot drift from the data.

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
  lib/api.ts                edge transforms and their response headers
  lib/lenses.ts             basemaps and overlays
  scripts/atlas.ts          the map island (MapLibre GL)
  pages/                    /, /period/[year], /api/*
  components/               reader, timeline, lens controls, provenance badge
  lib/atoms.ts              which public articles compose each period
  generated/atoms.json      the fetched text, by revision (committed)
scripts/atlas-manifest.mjs  measures public/data, writes src/generated/
scripts/*.py                the Python data pipeline
public/data/                GeoJSON by layer and year
docs/notes.md               early working notes, kept for provenance
```

## Development

```bash
pnpm install
pnpm atoms    # refetch the composed text from Wikipedia (not needed to build)
pnpm dev      # http://localhost:4321 — Astro dev, with /api/* running in workerd
pnpm check    # astro check across .astro and .ts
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

`wrangler.jsonc` sets no `main` or `assets`; `@astrojs/cloudflare` generates both
at build time. To attach a custom domain:

```jsonc
"routes": [{ "pattern": "geomat.example.com", "custom_domain": true }]
```

## Known limits

- The atom selection is three articles per period; a starting point, not a
  bibliography.
- GDP exists for one period (1980). The rest show borders only; none of their
  economic layers are interpolated, and the control is disabled rather than
  pretending otherwise.
- Boundaries are global but the framing is Central European; the viewport does
  the restricting.
- No ethnic or linguistic layers.

## Data

- Boundaries: CShapes 2.0 and EurAtlas/GEODATA world-1500, normalised to one schema.
- Basemaps: [OpenFreeMap](https://openfreemap.org) (Liberty, Positron, Dark) via
  MapLibre GL; OpenMapTiles data © OpenStreetMap contributors.
- Relief: Mapzen terrarium elevation tiles on AWS Open Data.
- GDP: World Bank `NY.GDP.MKTP.CD`, current US$, via `scripts/fetch_capital.py`.
- Period commentary: article extracts from [Wikipedia](https://www.wikipedia.org),
  CC BY-SA 4.0, quoted by revision. Each card links its source and the exact
  revision; the atlas writes none of that text.
