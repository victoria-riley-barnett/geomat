import type { FeatureCollection, Feature, Geometry } from 'geojson';
import { periodViews, viewBySlug, viewByYear, layerViewByKey, manifestSummary } from './atlas-data';

/**
 * Shared response builders for the /api endpoints.
 *
 * These run on the Worker at the edge. In `astro dev` they run in Vite's Node
 * process, which has no ASSETS binding, so static geometry falls back to a
 * same-origin fetch from the dev server's public/ directory.
 */

export interface AssetsBinding {
  fetch(input: Request | URL | string): Promise<Response>;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'access-control-allow-origin': '*',
};

/** Bump when the response *shape* changes; it participates in every ETag. */
const API_VERSION = 1;

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body, null, 2), {
    ...init,
    headers: { ...JSON_HEADERS, ...(init.headers as Record<string, string> | undefined) },
  });
}

export function errorResponse(status: number, message: string, hint?: string): Response {
  return jsonResponse({ error: message, hint }, { status });
}

function withCache(response: Response, maxAge: number, sMaxAge: number): Response {
  const headers = new Headers(response.headers);
  headers.set('cache-control', `public, max-age=${maxAge}, s-maxage=${sMaxAge}, stale-while-revalidate=604800`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function atlasIndex(): Response {
  return withCache(
    jsonResponse({
      name: 'geomat atlas',
      description:
        'A historical-geography atlas of Central Europe. Every period carries its provenance and the measured facts of the file behind it.',
      version: API_VERSION,
      generatedAt: manifestSummary.generatedAt,
      fileCount: manifestSummary.fileCount,
      totalBytes: manifestSummary.totalBytes,
      identicalFileGroups: manifestSummary.duplicateGroups,
      periods: periodViews.map((period) => ({
        slug: period.slug,
        year: period.year,
        label: period.label,
        summary: period.summary,
        href: `/period/${period.year}`,
        api: `/api/period/${period.year}`,
        provenance: {
          boundaries: { kind: period.boundaries.kind, source: period.boundaries.source, note: period.boundaries.note },
          capitals: { kind: period.capitals.kind, source: period.capitals.source, note: period.capitals.note },
        },
      })),
    }),
    300,
    86_400,
  );
}

export function periodResponse(identifier: string): Response {
  const period = /^\d+$/.test(identifier)
    ? viewByYear(Number(identifier))
    : viewBySlug(identifier);
  if (!period) {
    return errorResponse(404, `No period matches "${identifier}".`, 'Try /api/atlas for the index.');
  }
  return withCache(
    jsonResponse({
      version: API_VERSION,
      slug: period.slug,
      year: period.year,
      label: period.label,
      summary: period.summary,
      page: `/period/${period.year}`,
      layers: {
        boundaries: {
          kind: period.boundaries.kind,
          source: period.boundaries.source,
          note: period.boundaries.note,
          url: period.boundaries.url,
          features: period.boundaries.facts?.features ?? null,
          bytes: period.boundaries.facts?.bytes ?? null,
          bbox: period.boundaries.facts?.bbox ?? null,
          identicalTo: period.boundaries.identicalTo,
        },
        capitals: {
          kind: period.capitals.kind,
          source: period.capitals.source,
          note: period.capitals.note,
          url: period.capitals.url,
          features: period.capitals.facts?.features ?? null,
          bytes: period.capitals.facts?.bytes ?? null,
          bbox: period.capitals.facts?.bbox ?? null,
          identicalTo: period.capitals.identicalTo,
        },
      },
    }),
    300,
    86_400,
  );
}

function parseBbox(value: string | null): [number, number, number, number] | null {
  if (!value) return null;
  const parts = value.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return parts as [number, number, number, number];
}

function walkGeometry(
  geometry: Geometry | null | undefined,
  visit: (coordinate: [number, number]) => void,
): void {
  if (!geometry) return;
  if (geometry.type === 'GeometryCollection') {
    for (const child of geometry.geometries) walkGeometry(child, visit);
    return;
  }
  const stack: unknown[] = [geometry.coordinates];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!Array.isArray(node)) continue;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      visit(node as [number, number]);
      continue;
    }
    for (const child of node) stack.push(child);
  }
}

function featureBbox(feature: Feature): [number, number, number, number] | null {
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  walkGeometry(feature.geometry, ([lng, lat]) => {
    if (lng < bbox[0]!) bbox[0] = lng;
    if (lat < bbox[1]!) bbox[1] = lat;
    if (lng > bbox[2]!) bbox[2] = lng;
    if (lat > bbox[3]!) bbox[3] = lat;
  });
  return Number.isFinite(bbox[0]!) ? (bbox as [number, number, number, number]) : null;
}

function roundGeometry(geometry: Geometry | null | undefined, factor: number): void {
  walkGeometry(geometry, (coordinate) => {
    coordinate[0] = Math.round(coordinate[0] * factor) / factor;
    coordinate[1] = Math.round(coordinate[1] * factor) / factor;
  });
}

async function readRawGeometry(
  request: Request,
  assets: AssetsBinding | undefined,
  key: string,
): Promise<string> {
  const assetUrl = new URL(`/data/${key}.geojson`, request.url);
  const response = assets ? await assets.fetch(assetUrl) : await fetch(assetUrl);
  if (!response.ok) throw new Error(`${key} responded ${response.status}`);
  return response.text();
}

/**
 * Serves geometry from a file the manifest knows about, with two transforms the
 * browser would otherwise have to do on the main thread:
 *
 *   ?decimals=3   coordinate precision (0-6)
 *   ?bbox=w,s,e,n keep only features whose extent intersects the box
 *
 * Weak ETags are derived from the source file's hash plus the transform
 * parameters, so identical requests revalidate to a 304 and transformed
 * variants cache independently at the edge.
 */
export async function geoResponse(
  request: Request,
  url: URL,
  assets: AssetsBinding | undefined,
  path: string[],
): Promise<Response> {
  const joined = path.join('/').replace(/\.geojson$/, '');
  const [layer, stem] = joined.split('/');
  if (!layer || !stem) return errorResponse(404, 'Expected /api/geo/<layer>/<year>.geojson');

  // Only files the manifest measured are servable; this is what stops a typo
  // from turning into a quietly empty map.
  const known = layerViewByKey(joined);
  if (!known?.facts) {
    return errorResponse(404, `No measured geometry at "${joined}".`, 'GET /api/atlas lists what exists.');
  }

  const decimals = Math.max(0, Math.min(6, Number(url.searchParams.get('decimals') ?? 4) || 4));
  const bbox = parseBbox(url.searchParams.get('bbox'));
  const bboxKey = bbox ? bbox.map((n) => n.toFixed(3)).join(',') : 'all';
  const etag = `W/"${known.facts.sha256}-d${decimals}-b${bboxKey}-v${API_VERSION}"`;

  const commonHeaders: Record<string, string> = {
    'access-control-allow-origin': '*',
    'cache-control': 'public, max-age=60, s-maxage=86400, stale-while-revalidate=604800',
    etag,
    'x-geomat-source': `${layer}/${stem}`,
  };

  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: commonHeaders });
  }

  let raw: string;
  try {
    raw = await readRawGeometry(request, assets, joined);
  } catch (error) {
    return errorResponse(502, 'Could not read the source geometry.', String(error));
  }

  const collection = JSON.parse(raw) as FeatureCollection;
  const factor = 10 ** decimals;
  const features = bbox
    ? collection.features.filter((feature) => {
        const extent = featureBbox(feature);
        if (!extent) return false;
        return !(extent[2] < bbox[0] || extent[0] > bbox[2] || extent[3] < bbox[1] || extent[1] > bbox[3]);
      })
    : collection.features;

  for (const feature of features) roundGeometry(feature.geometry, factor);

  const body = JSON.stringify({ type: 'FeatureCollection', features });

  return new Response(body, {
    headers: {
      ...commonHeaders,
      'content-type': 'application/geo+json; charset=utf-8',
      'x-geomat-features': String(features.length),
      'x-geomat-source-features': String(collection.features.length),
      'x-geomat-bytes': String(body.length),
    },
  });
}
