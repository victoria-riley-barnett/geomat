import type { APIRoute } from 'astro';
import { atomById } from '../../../lib/composition';

export const prerender = false;

/**
 * One atom, as served. The ETag is the Wikipedia revision, so a caller that
 * already has revision 1385718923 revalidates to a 304 rather than refetching
 * text that has not changed.
 */
export const GET: APIRoute = ({ params, request }) => {
  const atom = atomById(params.id ?? '');
  if (!atom) {
    return new Response(JSON.stringify({ error: `no atom "${params.id}"` }), {
      status: 404,
      headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' },
    });
  }

  const etag = `W/"rev-${atom.revision}"`;
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'public, max-age=3600, s-maxage=86400',
    etag,
    'access-control-allow-origin': '*',
  };

  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(JSON.stringify(atom, null, 2), { headers });
};
