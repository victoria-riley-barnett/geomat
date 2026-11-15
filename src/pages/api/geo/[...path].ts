import type { APIRoute } from 'astro';
import * as cloudflare from 'cloudflare:workers';
import { geoResponse, type AssetsBinding } from '../../../lib/api';

export const prerender = false;

/**
 * Astro v6+ removed `locals.runtime.env`; Workers bindings now arrive through
 * the `cloudflare:workers` module.
 */
function assetsBinding(): AssetsBinding | undefined {
  const bindings = (cloudflare as { env?: { ASSETS?: AssetsBinding } }).env;
  return bindings?.ASSETS;
}

export const GET: APIRoute = ({ request, url, params }) => {
  const segments = (params.path ?? '').split('/').filter(Boolean);
  return geoResponse(request, url, assetsBinding(), segments);
};

export const OPTIONS: APIRoute = () =>
  new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-max-age': '86400',
    },
  });
