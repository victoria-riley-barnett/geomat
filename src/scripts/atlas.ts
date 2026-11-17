/*
 * The atlas island.
 *
 * One MapLibre map, three basemaps, three data overlays, and one period at a
 * time. Geometry arrives from the Worker (/api/geo/...) already precision-
 * reduced, so scrubbing the timeline moves kilobytes, not megabytes.
 */
import maplibregl from 'maplibre-gl';
import type { PeriodView } from '../lib/atlas-data';
import type { Camera } from '../lib/periods';
import type { AtlasState, Patch } from '../lib/state';
import { isSameState, needsGeometry, periodOf, readState, withOverlay, writeState } from '../lib/state';

type BaseKey = 'political' | 'atlas' | 'night';
type OverlayKey = 'boundaries' | 'gdp' | 'relief';

interface Payload {
  activeSlug: string;
  base: BaseKey;
  overlays: OverlayKey[];
  camera: Camera;
  periods: PeriodView[];
}

interface LayerDescriptor {
  kind: string;
  source: string;
  note?: string;
  url: string | null;
  features: number | null;
}

interface PeriodDescriptor {
  slug: string;
  year: number;
  layers: { boundaries: LayerDescriptor; gdp: LayerDescriptor };
}

const BASE_STYLES: Record<BaseKey, string> = {
  political: 'https://tiles.openfreemap.org/styles/liberty',
  atlas: 'https://tiles.openfreemap.org/styles/positron',
  night: 'https://tiles.openfreemap.org/styles/dark',
};

const SOURCE_BOUNDARIES = 'atlas-boundaries';
const SOURCE_CAPITALS = 'atlas-gdp';
const SOURCE_DEM = 'atlas-dem';

const PAYLOAD = readPayload();
if (PAYLOAD) start(PAYLOAD);

function readPayload(): Payload | null {
  const node = document.getElementById('atlas-data');
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent) as Payload;
  } catch {
    return null;
  }
}

function start(payload: Payload): void {
  const mapNode = document.getElementById('map');
  const status = document.getElementById('map-status');
  const shell = document.querySelector<HTMLElement>('.atlas');
  if (!mapNode || !status) return;

  const bySlug = new Map(payload.periods.map((period) => [period.slug, period]));
  const descriptors = new Map<number, Promise<PeriodDescriptor>>();

  // One value holds the atlas state. Every surface is a projection of it, so a
  // control cannot disagree with the address bar or with the map.
  let current: AtlasState = readState(
    new URL(window.location.href),
    payload.periods,
    payload.activeSlug,
    payload.overlays,
  );
  const initialBase = current.base;

  const map = new maplibregl.Map({
    container: mapNode,
    style: BASE_STYLES[current.base],
    center: payload.camera.center,
    zoom: payload.camera.zoom,
    pitch: payload.camera.pitch,
    bearing: payload.camera.bearing,
    attributionControl: { compact: true },
    maxPitch: 60,
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-left');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }), 'bottom-left');

  // Dev-only handle, for poking at the map from the console while iterating.
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __geomat: {
        map,
        get state() {
          return current;
        },
        dispatch: (patch: Patch, announce?: boolean) => dispatch(patch, announce),
      },
    });
  }

  let ready = false;
  let pendingAbort: AbortController | null = null;
  let lastGeometry: { boundaries: GeometryResult | null; gdp: GeometryResult | null } = {
    boundaries: null,
    gdp: null,
  };

  function setStatus(message: string, kind: 'loading' | 'ready' | 'error' = 'loading'): void {
    status!.dataset.state = kind;
    status!.innerHTML = message;
  }

  /* --- layers ------------------------------------------------------------ */

  function firstSymbolLayerId(): string | undefined {
    return map.getStyle()?.layers.find((layer) => layer.type === 'symbol')?.id;
  }

  function ensureSourcesAndLayers(): void {
    if (!map.getSource(SOURCE_DEM)) {
      map.addSource(SOURCE_DEM, {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        tileSize: 256,
        encoding: 'terrarium',
        maxzoom: 13,
        attribution: 'Elevation: Mapzen / AWS Open Data',
      });
    }
    if (!map.getSource(SOURCE_BOUNDARIES)) {
      map.addSource(SOURCE_BOUNDARIES, { type: 'geojson', data: emptyCollection() });
    }
    if (!map.getSource(SOURCE_CAPITALS)) {
      map.addSource(SOURCE_CAPITALS, { type: 'geojson', data: emptyCollection() });
    }

    const beforeId = firstSymbolLayerId();

    if (!map.getLayer('atlas-relief')) {
      map.addLayer(
        {
          id: 'atlas-relief',
          type: 'hillshade',
          source: SOURCE_DEM,
          layout: { visibility: 'none' },
          paint: {
            'hillshade-exaggeration': 0.35,
            'hillshade-shadow-color': '#2b2a25',
            'hillshade-highlight-color': '#ffffff',
            'hillshade-accent-color': '#5b564a',
            'hillshade-illumination-direction': 315,
          },
        },
        beforeId,
      );
    }

    if (!map.getLayer('atlas-boundaries-fill')) {
      map.addLayer(
        {
          id: 'atlas-boundaries-fill',
          type: 'fill',
          source: SOURCE_BOUNDARIES,
          layout: { visibility: 'none' },
          paint: { 'fill-color': '#a8403a', 'fill-opacity': 0.1 },
        },
        firstSymbolLayerId(),
      );
    }

    if (!map.getLayer('atlas-boundaries-line')) {
      map.addLayer(
        {
          id: 'atlas-boundaries-line',
          type: 'line',
          source: SOURCE_BOUNDARIES,
          layout: { visibility: 'none', 'line-join': 'round' },
          paint: {
            'line-color': '#a8403a',
            'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 6, 1.6, 10, 3],
            'line-opacity': 0.92,
          },
        },
        firstSymbolLayerId(),
      );
    }

    if (!map.getLayer('atlas-gdp')) {
      map.addLayer(
        {
          id: 'atlas-gdp',
          type: 'circle',
          source: SOURCE_CAPITALS,
          layout: { visibility: 'none' },
          paint: {
            // ln of GDP per capita: 700 to 20,000 dollars on one scale.
            'circle-radius': ['interpolate', ['linear'], ['ln', ['get', 'gdp_per_capita']], 6.5, 3, 10, 18],
            'circle-color': '#2b7a78',
            'circle-opacity': 0.8,
            'circle-stroke-color': '#f6f2ea',
            'circle-stroke-width': 1,
            'circle-stroke-opacity': 0.9,
          },
        },
        firstSymbolLayerId(),
      );
    }

    applyOverlayVisibility(current);
  }

  function applyOverlayVisibility(state: AtlasState): void {
    const on = (key: OverlayKey): 'visible' | 'none' => (state.overlays.includes(key) ? 'visible' : 'none');
    if (!map.getLayer('atlas-relief')) return;
    map.setLayoutProperty('atlas-relief', 'visibility', on('relief'));
    map.setLayoutProperty('atlas-boundaries-fill', 'visibility', on('boundaries'));
    map.setLayoutProperty('atlas-boundaries-line', 'visibility', on('boundaries'));
    map.setLayoutProperty('atlas-gdp', 'visibility', on('gdp'));
  }

  function emptyCollection(): GeoJSON.FeatureCollection {
    return { type: 'FeatureCollection', features: [] };
  }

  function setData(source: string, data: GeoJSON.FeatureCollection): void {
    (map.getSource(source) as maplibregl.GeoJSONSource | undefined)?.setData(data);
  }

  /* --- data -------------------------------------------------------------- */

  function descriptorFor(year: number): Promise<PeriodDescriptor> {
    const cached = descriptors.get(year);
    if (cached) return cached;
    // Descriptors carry cache headers for the edge; in dev the browser's own
    // copy outlives a data refresh and quietly serves the old provenance.
    const request = fetch(`/api/period/${year}`, {
      headers: { accept: 'application/json' },
      cache: import.meta.env.DEV ? 'no-store' : 'default',
    })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<PeriodDescriptor>;
      })
      .catch((error: unknown) => {
        descriptors.delete(year);
        throw error;
      });
    descriptors.set(year, request);
    return request;
  }

  interface GeometryResult {
    collection: GeoJSON.FeatureCollection;
    features: number;
    sourceFeatures: number;
    bytes: number;
  }

  /** Generous viewport box, so a small pan does not leave the edge bare. */
  function viewportBbox(): string {
    const bounds = map.getBounds();
    const padLng = (bounds.getEast() - bounds.getWest()) * 0.2;
    const padLat = (bounds.getNorth() - bounds.getSouth()) * 0.2;
    const round = (value: number): number => Math.round(value * 1000) / 1000;
    return [
      round(Math.max(-180, bounds.getWest() - padLng)),
      round(Math.max(-85, bounds.getSouth() - padLat)),
      round(Math.min(180, bounds.getEast() + padLng)),
      round(Math.min(85, bounds.getNorth() + padLat)),
    ].join(',');
  }

  function withBbox(url: string, bbox: string): string {
    const next = new URL(url, window.location.origin);
    next.searchParams.set('bbox', bbox);
    return `${next.pathname}${next.search}`;
  }

  async function fetchGeometry(
    url: string | null,
    bbox: string,
    signal: AbortSignal,
  ): Promise<GeometryResult | null> {
    if (!url) return null;
    const response = await fetch(withBbox(url, bbox), {
      signal,
      headers: { accept: 'application/geo+json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const collection = (await response.json()) as GeoJSON.FeatureCollection;
    return {
      collection,
      features: Number(response.headers.get('x-geomat-features') ?? collection.features.length),
      sourceFeatures: Number(response.headers.get('x-geomat-source-features') ?? collection.features.length),
      bytes: Number(response.headers.get('x-geomat-bytes') ?? 0),
    };
  }

  /** Makes the edge transform visible: what actually crossed the wire. */
  function updateMeter(boundaries: GeometryResult | null, gdp: GeometryResult | null): void {
    const meter = document.getElementById('map-meter');
    if (!meter) return;
    if (!boundaries && !gdp) {
      meter.dataset.visible = 'false';
      return;
    }
    const parts: string[] = [];
    if (boundaries) parts.push(`${boundaries.features}/${boundaries.sourceFeatures} borders`);
    if (gdp) parts.push(`${gdp.features} GDP`);
    if (boundaries?.bytes) parts.push(`${Math.max(1, Math.round(boundaries.bytes / 1024))} kB`);
    meter.textContent = parts.join(' · ');
    meter.dataset.visible = 'true';
  }

  async function projectData(state: AtlasState, announce = true): Promise<void> {
    const view = periodOf(state, payload.periods);
    if (!view) return;

    pendingAbort?.abort();
    const controller = new AbortController();
    pendingAbort = controller;

    if (announce) setStatus(`<span class="spinner"></span><strong>${view.year}</strong> loading outlines`);

    try {
      const descriptor = await descriptorFor(view.year);
      const bbox = viewportBbox();
      const [boundaries, gdp] = await Promise.all([
        state.overlays.includes('boundaries')
          ? fetchGeometry(descriptor.layers.boundaries.url, bbox, controller.signal)
          : Promise.resolve(null),
        state.overlays.includes('gdp')
          ? fetchGeometry(descriptor.layers.gdp.url, bbox, controller.signal)
          : Promise.resolve(null),
      ]);

      if (controller.signal.aborted) return;

      lastGeometry = { boundaries, gdp };
      setData(SOURCE_BOUNDARIES, boundaries?.collection ?? emptyCollection());
      setData(SOURCE_CAPITALS, gdp?.collection ?? emptyCollection());
      updateMeter(boundaries, gdp);

      const borders = descriptor.layers.boundaries;
      setStatus(
        borders.kind === 'absent'
          ? `<strong>${view.year}</strong> — no boundary survey exists for this period`
          : `<strong>${boundaries?.features ?? borders.features ?? 0}</strong> borders in view · ${borders.kind === 'dataset' ? 'surveyed' : borders.kind}`,
        'ready',
      );
      prefetchNeighbours(view);
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus(
        `<strong>Could not load ${view.year}</strong><span>${(error as Error).message}</span>`,
        'error',
      );
      lastGeometry = { boundaries: null, gdp: null };
      updateMeter(null, null);
    }
  }

  /* --- state plumbing ---------------------------------------------------- */

  /**
   * The only way state changes. Everything the user sees is recomputed from
   * the new value, so no surface keeps a copy that can drift.
   */
  function dispatch(patch: Patch, announce = true): void {
    const previous = current;
    const next: AtlasState = {
      slug: patch.slug ?? previous.slug,
      base: patch.base ?? previous.base,
      overlays: patch.overlays ?? previous.overlays,
    };
    if (isSameState(previous, next)) return;
    current = next;

    projectChrome(next);
    projectUrl(next);
    projectOverlays(next);

    if (next.base !== previous.base) {
      projectStyle(next);
      return;
    }
    if (ready && needsGeometry(previous, next)) void projectData(next, announce);
  }

  /** The rail and the reader follow the state; the state never follows them. */
  function projectChrome(state: AtlasState): void {
    const view = periodOf(state, payload.periods);
    for (const article of document.querySelectorAll<HTMLElement>('.reader-article')) {
      article.hidden = article.dataset.slug !== state.slug;
    }
    for (const tick of document.querySelectorAll<HTMLButtonElement>('.tick')) {
      tick.setAttribute('aria-current', String(tick.dataset.slug === state.slug));
    }
    const range = document.getElementById('period-range') as HTMLInputElement | null;
    if (range && view) {
      const index = payload.periods.findIndex((period) => period.slug === state.slug);
      range.value = String(index);
      range.style.setProperty('--fill', `${(index / (payload.periods.length - 1)) * 100}%`);
      range.setAttribute('aria-valuetext', `${view.year}, ${view.label}`);
    }
    const readout = document.getElementById('period-readout');
    if (readout && view) readout.textContent = `${view.year} — ${view.label}`;
    if (view) document.title = `${view.label} (${view.year}) — geomat`;

    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="base"]')) {
      input.checked = input.value === state.base;
    }
    const hasGdp = view?.gdp.kind !== 'absent';
    for (const input of document.querySelectorAll<HTMLInputElement>('input[data-overlay]')) {
      const key = input.dataset.overlay as OverlayKey;
      input.checked = state.overlays.includes(key);
      if (key === 'gdp') {
        input.disabled = !hasGdp;
        input.closest('.pill')?.classList.toggle('is-unavailable', !hasGdp);
        input.closest('.pill')?.setAttribute(
          'title',
          hasGdp ? 'Maddison estimate, GDP per capita' : `No estimate for ${view?.year ?? 'this year'}`,
        );
      }
    }
  }

  function projectUrl(state: AtlasState): void {
    const view = periodOf(state, payload.periods);
    const query = new URLSearchParams(writeState(state, payload.periods));
    // On a period page the path already names the year, so the query does not
    // repeat it — and the path must follow the state, not lag behind it.
    if (view && window.location.pathname.startsWith('/period/')) {
      query.delete('period');
      window.history.replaceState(null, '', `/period/${view.year}?${query}`);
      return;
    }
    window.history.replaceState(null, '', writeState(state, payload.periods));
  }

  function projectOverlays(state: AtlasState): void {
    applyOverlayVisibility(state);
    // The meter counts what crossed the wire for the layers actually shown.
    updateMeter(
      state.overlays.includes('boundaries') ? lastGeometry.boundaries : null,
      state.overlays.includes('gdp') ? lastGeometry.gdp : null,
    );
  }

  function projectStyle(state: AtlasState): void {
    if (!ready) return;
    const centre = map.getCenter();
    const camera = {
      center: [centre.lng, centre.lat] as [number, number],
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };
    map.setStyle(BASE_STYLES[state.base], { diff: false });
    map.once('style.load', () => {
      map.jumpTo(camera);
      ensureSourcesAndLayers();
      void projectData(current, false);
    });
  }

  function prefetchNeighbours(view: PeriodView): void {
    const index = payload.periods.findIndex((period) => period.slug === view.slug);
    for (const offset of [-1, 1]) {
      const neighbour = payload.periods[index + offset];
      if (neighbour) void descriptorFor(neighbour.year).catch(() => undefined);
    }
  }

  /* --- inspection -------------------------------------------------------- */

  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '260px', offset: 10 });

  function escapeHtml(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, (char) => {
      switch (char) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        default: return '&#39;';
      }
    });
  }

  function formatPerCapita(value: unknown): string {
    const amount = Number(value);
    return Number.isFinite(amount) ? `$${Math.round(amount).toLocaleString('en-US')}` : 'no estimate';
  }

  map.on('click', 'atlas-gdp', (event) => {
    const feature = event.features?.[0];
    if (!feature) return;
    const properties = (feature.properties ?? {}) as Record<string, unknown>;
    popup
      .setLngLat((feature.geometry as GeoJSON.Point).coordinates as [number, number])
      .setHTML(
        `<div class="popup">
           <p class="popup-kicker">${formatPerCapita(properties.gdp_per_capita)} per head</p>
           <h3 class="popup-title">${escapeHtml(properties.name ?? properties.country)}</h3>
           ${properties.source ? `<p class="popup-body">${escapeHtml(properties.source)}</p>` : ''}
         </div>`,
      )
      .addTo(map);
  });

  map.on('click', 'atlas-boundaries-fill', (event) => {
    // A point is a much smaller target than the polygon under it: when the
    // click lands on both, the point is what the reader was aiming at.
    if (map.queryRenderedFeatures(event.point, { layers: ['atlas-gdp'] }).length > 0) return;
    const feature = event.features?.[0];
    if (!feature) return;
    const properties = (feature.properties ?? {}) as Record<string, unknown>;
    const name = properties.NAME ?? properties.name ?? 'Unnamed polity';
    const subject = properties.SUBJECTO && properties.SUBJECTO !== name ? String(properties.SUBJECTO) : null;
    popup
      .setLngLat(event.lngLat)
      .setHTML(
        `<div class="popup">
           <p class="popup-kicker">Border</p>
           <h3 class="popup-title">${escapeHtml(name)}</h3>
           ${subject ? `<p class="popup-body">Subject to ${escapeHtml(subject)}</p>` : ''}
         </div>`,
      )
      .addTo(map);
  });

  for (const layer of ['atlas-gdp', 'atlas-boundaries-fill']) {
    map.on('mouseenter', layer, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', layer, () => {
      map.getCanvas().style.cursor = '';
    });
  }

  /* --- controls ---------------------------------------------------------- */

  document.querySelectorAll<HTMLButtonElement>('.tick').forEach((tick) => {
    tick.addEventListener('click', () => {
      const slug = tick.dataset.slug;
      if (slug) dispatch({ slug });
    });
  });

  const range = document.getElementById('period-range') as HTMLInputElement | null;
  range?.addEventListener('input', () => {
    const view = payload.periods[Number(range.value)];
    if (view) dispatch({ slug: view.slug }, false);
  });

  document.querySelectorAll<HTMLInputElement>('input[name="base"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.checked) dispatch({ base: input.value as BaseKey }, false);
    });
  });

  document.querySelectorAll<HTMLInputElement>('input[data-overlay]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.overlay as OverlayKey;
      dispatch({ overlays: withOverlay(current.overlays, key, input.checked) }, false);
    });
  });

  const readerToggle = document.querySelector<HTMLButtonElement>('.reader-toggle');
  const syncReaderToggle = (): void => {
    readerToggle?.setAttribute('aria-expanded', String(shell?.dataset.reader === 'open'));
  };
  readerToggle?.addEventListener('click', () => {
    if (!shell) return;
    shell.dataset.reader = shell.dataset.reader === 'open' ? 'closed' : 'open';
    syncReaderToggle();
  });
  syncReaderToggle();

  document.querySelectorAll<HTMLAnchorElement>('a[data-select-period]').forEach((link) => {
    link.addEventListener('click', (event) => {
      const slug = link.dataset.selectPeriod;
      if (!slug || !bySlug.has(slug)) return;
      event.preventDefault();
      dispatch({ slug });
      if (shell) shell.dataset.reader = 'open';
    });
  });

  /* --- boot -------------------------------------------------------------- */

  map.on('load', () => {
    ready = true;
    ensureSourcesAndLayers();
    // A basemap picked while tiles were still arriving wins over the initial one.
    if (current.base !== initialBase) {
      projectStyle(current);
      return;
    }
    projectChrome(current);
    void projectData(current, false);
  });

  map.on('error', (event) => {
    const message = event.error?.message ?? 'unknown error';
    if (!ready) setStatus(`<strong>Map failed to load</strong><span>${message}</span>`, 'error');
  });

  // Panning should re-cut the data at the edge rather than keep the whole world
  // in memory. Debounced so a drag is one request, not thirty.
  let moveTimer: number | undefined;
  map.on('moveend', () => {
    if (!ready) return;
    window.clearTimeout(moveTimer);
    moveTimer = window.setTimeout(() => {
      void projectData(current, false);
    }, 350);
  });

  const observer = new ResizeObserver(() => map.resize());
  observer.observe(mapNode);

  // Seed the UI before the map finishes so the scrubber is live immediately.
  if (shell) {
    shell.dataset.reader = window.matchMedia('(max-width: 900px)').matches ? 'closed' : 'open';
  }
  projectChrome(current);
  projectUrl(current);
}
