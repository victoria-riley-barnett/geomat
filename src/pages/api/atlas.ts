import type { APIRoute } from 'astro';
import { atlasIndex } from '../../lib/api';

export const prerender = false;

export const GET: APIRoute = () => atlasIndex();
