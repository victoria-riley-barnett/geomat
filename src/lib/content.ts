import { getCollection, render } from 'astro:content';
import { DEFAULT_CAMERA } from './periods';
import { periodViews, type PeriodView } from './atlas-data';
import type { BaseKey, OverlayKey } from './lenses';

export interface ReaderItem {
  view: PeriodView;
  // The compiled markdown component. Astro's content types differ between
  // versions, so this stays deliberately loose.
  Body: any;
}

/**
 * Every period's prose is rendered into every page so the timeline can switch
 * periods without a navigation. A period with no narrative file is a build
 * error, not an empty panel.
 */
export async function loadReaderItems(): Promise<ReaderItem[]> {
  const entries = await getCollection('periods');
  const bySlug = new Map<string, (typeof entries)[number]>(
    entries.map((entry: (typeof entries)[number]) => [entry.id, entry]),
  );

  return Promise.all(
    periodViews.map(async (view) => {
      const entry = bySlug.get(view.slug);
      if (!entry) {
        throw new Error(
          `Missing narrative for "${view.slug}". Expected src/content/periods/${view.slug}.md`,
        );
      }
      const { Content } = await render(entry);
      return { view, Body: Content };
    }),
  );
}

export function atlasPayload(options: {
  activeSlug: string;
  base: BaseKey;
  overlays: OverlayKey[];
}): string {
  const payload = {
    activeSlug: options.activeSlug,
    base: options.base,
    overlays: options.overlays,
    camera: DEFAULT_CAMERA,
    periods: periodViews,
  };
  // Keep the JSON from terminating its own script element.
  return JSON.stringify(payload).replace(/</g, '\\u003c');
}
