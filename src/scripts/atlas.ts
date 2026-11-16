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
import { parseBase, parseOverlays } from '../lib/lenses';

type BaseKey = 'political' | 'atlas' | 'night';
type OverlayKey = 'boundaries' | 'capitals' | 'relief';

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
  layers: { boundaries: LayerDescriptor; capitals: LayerDescriptor };
}

const BASE_STYLES: Record<BaseKey, string> = {
  political: 'https://tiles.openfreemap.org/styles/liberty',
  atlas: 'https://tiles.openfreemap.org/styles/positron',
  night: 'https://tiles.openfreemap.org/styles/dark',
};

const SOURCE_BOUNDARIES = 'atlas-boundaries';
const SOURCE_CAPITALS = 'atlas-capitals';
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

  // A shared link must beat the server-rendered default, otherwise ?period=1914
  // would flash 1980 first.
  const params = new URL(window.location.href).searchParams;
  const requested = payload.periods.find((period) => period.year === Number(params.get('period')));
  const state: { slug: string; base: BaseKey; overlays: Set<OverlayKey> } = {
    slug: requested?.slug ?? (bySlug.has(payload.activeSlug) ? payload.activeSlug : payload.periods[0]!.slug),
    base: parseBase(params.get('base')),
    overlays: new Set(parseOverlays(params.get('layers'))),
  };
  if (state.overlays.size === 0 && params.get('layers') === null) {
    for (const overlay of payload.overlays) state.overlays.add(overlay);
  }

  const map = new maplibregl.Map({
    container: mapNode,
    style: BASE_STYLES[state.base],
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
    Object.assign(window, { __geomat: { map, state, selectPeriod: (s: string) => selectPeriod(s) } });
  }

  let ready = false;
  let pendingAbort: AbortController | null = null;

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
          paint: { 'fill-color': '#c2402f', 'fill-opacity': 0.1 },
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
            'line-color': '#b03a2b',
            'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 6, 1.6, 10, 3],
            'line-opacity': 0.92,
          },
        },
        firstSymbolLayerId(),
      );
    }

    if (!map.getLayer('atlas-capitals')) {
      map.addLayer(
        {
          id: 'atlas-capitals',
          type: 'circle',
          source: SOURCE_CAPITALS,
          layout: { visibility: 'none' },
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['get', 'economic_weight'], 0, 2.5, 10, 11],
            'circle-color': '#0e5c74',
            'circle-opacity': 0.8,
            'circle-stroke-color': '#f6f2ea',
            'circle-stroke-width': 1,
            'circle-stroke-opacity': 0.9,
          },
        },
        firstSymbolLayerId(),
      );
    }

    applyOverlayVisibility();
  }

  function applyOverlayVisibility(): void {
    const on = (key: OverlayKey): 'visible' | 'none' => (state.overlays.has(key) ? 'visible' : 'none');
    if (!map.getLayer('atlas-relief')) return;
    map.setLayoutProperty('atlas-relief', 'visibility', on('relief'));
    map.setLayoutProperty('atlas-boundaries-fill', 'visibility', on('boundaries'));
    map.setLayoutProperty('atlas-boundaries-line', 'visibility', on('boundaries'));
    map.setLayoutProperty('atlas-capitals', 'visibility', on('capitals'));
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
    const request = fetch(`/api/period/${year}`, { headers: { accept: 'application/json' } })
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
  function updateMeter(boundaries: GeometryResult | null, capitals: GeometryResult | null): void {
    const meter = document.getElementById('map-meter');
    if (!meter) return;
    if (!boundaries && !capitals) {
      meter.dataset.visible = 'false';
      return;
    }
    const parts: string[] = [];
    if (boundaries) parts.push(`${boundaries.features}/${boundaries.sourceFeatures} borders`);
    if (capitals) parts.push(`${capitals.features} capitals`);
    if (boundaries?.bytes) parts.push(`${Math.max(1, Math.round(boundaries.bytes / 1024))} kB`);
    meter.textContent = parts.join(' · ');
    meter.dataset.visible = 'true';
  }

  async function loadPeriod(view: PeriodView, announce = true): Promise<void> {
    pendingAbort?.abort();
    const controller = new AbortController();
    pendingAbort = controller;

    if (announce) setStatus(`<span class="spinner"></span><strong>${view.year}</strong> loading outlines`);

    try {
      const descriptor = await descriptorFor(view.year);
      const bbox = viewportBbox();
      const [boundaries, capitals] = await Promise.all([
        state.overlays.has('boundaries')
          ? fetchGeometry(descriptor.layers.boundaries.url, bbox, controller.signal)
          : Promise.resolve(null),
        state.overlays.has('capitals')
          ? fetchGeometry(descriptor.layers.capitals.url, bbox, controller.signal)
          : Promise.resolve(null),
      ]);

      if (controller.signal.aborted) return;

      if (boundaries) setData(SOURCE_BOUNDARIES, boundaries.collection);
      if (capitals) setData(SOURCE_CAPITALS, capitals.collection);
      updateMeter(boundaries, capitals);

      const borders = descriptor.layers.boundaries;
      setStatus(
        borders.kind === 'absent'
          ? `<strong>${view.year}</strong> — no boundary survey exists for this period`
          : `<strong>${boundaries?.features ?? borders.features ?? 0}</strong> borders in view · ${borders.kind === 'dataset' ? 'surveyed' : borders.kind}`,
        'ready',
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus(
        `<strong>Could not load ${view.year}</strong><span>${(error as Error).message}</span>`,
        'error',
      );
      updateMeter(null, null);
    }
  }

  /* --- state plumbing ---------------------------------------------------- */

  function syncUrl(): void {
    const view = bySlug.get(state.slug);
    if (!view) return;
    const params = new URLSearchParams();
    params.set('period', String(view.year));
    if (state.base !== 'political') params.set('base', state.base);
    params.set('layers', [...state.overlays].sort().join(',') || 'none');
    const next = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', next);

    if (shell) shell.dataset.reader = window.matchMedia('(max-width: 900px)').matches ? 'closed' : 'open';
  }

  function selectPeriod(slug: string, announce = true): void {
    const view = bySlug.get(slug);
    if (!view) return;
    state.slug = slug;

    for (const article of document.querySelectorAll<HTMLElement>('.reader-article')) {
      article.hidden = article.dataset.slug !== slug;
    }
    for (const tick of document.querySelectorAll<HTMLButtonElement>('.tick')) {
      tick.setAttribute('aria-current', String(tick.dataset.slug === slug));
    }
    const range = document.getElementById('period-range') as HTMLInputElement | null;
    if (range) {
      const index = payload.periods.findIndex((period) => period.slug === slug);
      range.value = String(index);
      range.style.setProperty('--fill', `${(index / (payload.periods.length - 1)) * 100}%`);
      range.setAttribute('aria-valuetext', `${view.year}, ${view.label}`);
    }
    const readout = document.getElementById('period-readout');
    if (readout) readout.textContent = `${view.year} — ${view.label}`;

    syncControls();
    syncUrl();
    // The map cannot hold data until its style exists; 'load' calls back in.
    if (ready) {
      void loadPeriod(view, announce);
      prefetchNeighbours(view);
    }
  }

  function prefetchNeighbours(view: PeriodView): void {
    const index = payload.periods.findIndex((period) => period.slug === view.slug);
    for (const offset of [-1, 1]) {
      const neighbour = payload.periods[index + offset];
      if (neighbour) void descriptorFor(neighbour.year).catch(() => undefined);
    }
  }

  /** URL state is the source of truth; the controls have to follow it. */
  function syncControls(): void {
    for (const input of document.querySelectorAll<HTMLInputElement>('input[name="base"]')) {
      input.checked = input.value === state.base;
    }
    for (const input of document.querySelectorAll<HTMLInputElement>('input[data-overlay]')) {
      input.checked = state.overlays.has(input.dataset.overlay as OverlayKey);
    }
  }

  function setBase(base: BaseKey): void {
    if (state.base === base) return;
    state.base = base;
    const center = map.getCenter();
    const camera = { center: [center.lng, center.lat] as [number, number], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
    map.setStyle(BASE_STYLES[base], { diff: false });
    map.once('style.load', () => {
      map.jumpTo(camera);
      ensureSourcesAndLayers();
      const view = bySlug.get(state.slug);
      if (view) void loadPeriod(view, false);
    });
    syncControls();
    syncUrl();
  }

  function toggleOverlay(overlay: OverlayKey, enabled: boolean): void {
    if (enabled) state.overlays.add(overlay);
    else state.overlays.delete(overlay);
    applyOverlayVisibility();
    syncControls();
    syncUrl();
    if ((overlay === 'boundaries' || overlay === 'capitals') && enabled) {
      const view = bySlug.get(state.slug);
      if (view) void loadPeriod(view, false);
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

  map.on('click', 'atlas-capitals', (event) => {
    const feature = event.features?.[0];
    if (!feature) return;
    const properties = (feature.properties ?? {}) as Record<string, unknown>;
    const weight = Number(properties.economic_weight ?? 0);
    popup
      .setLngLat((feature.geometry as GeoJSON.Point).coordinates as [number, number])
      .setHTML(
        `<div class="popup">
           <p class="popup-kicker">Capital concentration · ${weight}/10</p>
           <h3 class="popup-title">${escapeHtml(properties.name)}</h3>
           ${properties.description ? `<p class="popup-body">${escapeHtml(properties.description)}</p>` : ''}
         </div>`,
      )
      .addTo(map);
  });

  map.on('click', 'atlas-boundaries-fill', (event) => {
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

  for (const layer of ['atlas-capitals', 'atlas-boundaries-fill']) {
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
      if (slug) selectPeriod(slug);
    });
  });

  const range = document.getElementById('period-range') as HTMLInputElement | null;
  range?.addEventListener('input', () => {
    const view = payload.periods[Number(range.value)];
    if (view) selectPeriod(view.slug, false);
  });

  document.querySelectorAll<HTMLInputElement>('input[name="base"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.checked) setBase(input.value as BaseKey);
    });
  });

  document.querySelectorAll<HTMLInputElement>('input[data-overlay]').forEach((input) => {
    input.addEventListener('change', () => {
      toggleOverlay(input.dataset.overlay as OverlayKey, input.checked);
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
      selectPeriod(slug);
      if (shell) shell.dataset.reader = 'open';
    });
  });

  /* --- boot -------------------------------------------------------------- */

  map.on('load', () => {
    ready = true;
    ensureSourcesAndLayers();
    selectPeriod(state.slug, false);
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
      const view = bySlug.get(state.slug);
      if (view) void loadPeriod(view, false);
    }, 350);
  });

  const observer = new ResizeObserver(() => map.resize());
  observer.observe(mapNode);

  // Seed the UI before the map finishes so the scrubber is live immediately.
  selectPeriod(state.slug, false);
}
