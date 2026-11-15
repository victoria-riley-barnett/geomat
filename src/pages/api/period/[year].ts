import type { APIRoute } from 'astro';
import { periodResponse } from '../../../lib/api';

export const prerender = false;

export const GET: APIRoute = ({ params }) => periodResponse(params.year ?? '');
