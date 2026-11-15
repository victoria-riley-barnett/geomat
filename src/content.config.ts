import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * Prose only. The structured model (years, provenance, which file backs which
 * period) lives in src/lib/periods.ts, because the Worker needs it too and
 * Astro content is not available at the edge.
 */
const periods = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/periods' }),
});

export const collections = { periods };
