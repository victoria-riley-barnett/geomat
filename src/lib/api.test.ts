import { describe, expect, it } from 'vitest';
import type { FeatureCollection } from 'geojson';
import { geoResponse } from './api';

/**
 * The edge transform is the part of this project that most easily breaks
 * silently: a wrong bbox quietly drops the wrong polities, a wrong precision
 * quietly removes coastline detail. These tests pin the contract.
 */

const FIXTURE: FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { NAME: 'Austria' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [9.530000001, 46.499999999],
            [17.160000004, 46.499999999],
            [17.160000004, 49.020000001],
            [9.530000001, 49.020000001],
            [9.530000001, 46.499999999],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { NAME: 'Japan' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [129.4, 31.0],
            [145.8, 31.0],
            [145.8, 45.5],
            [129.4, 45.5],
            [129.4, 31.0],
          ],
        ],
      },
    },
  ],
};

/** Stand-in for the Worker's ASSETS binding. */
const assets = {
  async fetch(): Promise<Response> {
    return new Response(JSON.stringify(FIXTURE), {
      headers: { 'content-type': 'application/json' },
    });
  },
};

function request(query = ''): { request: Request; url: URL } {
  const url = new URL(`https://example.test/api/geo/boundaries/1914.geojson${query}`);
  return { request: new Request(url), url };
}

async function fetchGeo(query = '', headers: Record<string, string> = {}) {
  const { url } = request(query);
  const req = new Request(url, { headers });
  return geoResponse(req, url, assets, ['boundaries', '1914.geojson']);
}

describe('geoResponse', () => {
  it('rejects geometry the manifest never measured', async () => {
    const url = new URL('https://example.test/api/geo/boundaries/1066.geojson');
    const response = await geoResponse(new Request(url), url, assets, ['boundaries', '1066.geojson']);
    expect(response.status).toBe(404);
  });

  it('keeps only features intersecting the requested bbox', async () => {
    const response = await fetchGeo('?bbox=5,44,20,52');
    const body = (await response.json()) as FeatureCollection;
    expect(body.features).toHaveLength(1);
    expect(body.features[0]!.properties!.NAME).toBe('Austria');
    expect(response.headers.get('x-geomat-features')).toBe('1');
  });

  it('returns everything when no bbox is given', async () => {
    const response = await fetchGeo();
    const body = (await response.json()) as FeatureCollection;
    expect(body.features).toHaveLength(2);
  });

  it('rounds coordinates to the requested precision and shrinks the payload', async () => {
    const response = await fetchGeo('?decimals=1');
    const body = (await response.json()) as FeatureCollection;
    const ring = (body.features[0]!.geometry as { coordinates: number[][][] }).coordinates[0]!;
    expect(ring[0]).toEqual([9.5, 46.5]);
    const bytes = Number(response.headers.get('x-geomat-bytes'));
    expect(bytes).toBeLessThan(JSON.stringify(FIXTURE).length);
  });

  it('revalidates an unchanged request to 304 using the source hash and params', async () => {
    const first = await fetchGeo('?decimals=3');
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();

    const second = await fetchGeo('?decimals=3', { 'if-none-match': etag! });
    expect(second.status).toBe(304);

    // A different precision is a different representation, so it must not
    // answer 304 off the same tag.
    const third = await fetchGeo('?decimals=2', { 'if-none-match': etag! });
    expect(third.status).toBe(200);
  });
});
