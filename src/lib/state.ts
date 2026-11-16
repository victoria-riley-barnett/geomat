import type { PeriodView } from './atlas-data';
import type { BaseKey, OverlayKey } from './lenses';
import { parseBase, parseOverlays } from './lenses';

/**
 * The atlas state is one value.
 *
 * The map, the rail, the reader and the address bar are projections of it, not
 * copies of it. Before this existed the island kept its own object, the DOM
 * held another (server-rendered), and the URL a third, reconciled by hand in
 * three places — which is how "?period=1914 drove the map but not the controls"
 * happened.
 */
export interface AtlasState {
  readonly slug: string;
  readonly base: BaseKey;
  readonly overlays: readonly OverlayKey[];
}

export type Patch = Partial<Pick<AtlasState, 'slug' | 'base'>> & {
  overlays?: readonly OverlayKey[];
};

/**
 * A shared link beats the server-rendered default, otherwise ?period=1914
 * would paint 1980 first and then correct itself.
 */
export function readState(
  url: URL,
  periods: readonly PeriodView[],
  fallbackSlug: string,
  defaults: readonly OverlayKey[],
): AtlasState {
  const params = url.searchParams;
  const requested = periods.find((period) => period.year === Number(params.get('period')));
  const known = periods.some((period) => period.slug === fallbackSlug);

  return {
    slug: requested?.slug ?? (known ? fallbackSlug : (periods[0]?.slug ?? fallbackSlug)),
    base: parseBase(params.get('base')),
    overlays: params.get('layers') === null ? defaults : parseOverlays(params.get('layers')),
  };
}

/** The query string for a state, with defaults left out so links stay short. */
export function writeState(state: AtlasState, periods: readonly PeriodView[]): string {
  const view = periods.find((period) => period.slug === state.slug);
  const params = new URLSearchParams();
  if (view) params.set('period', String(view.year));
  if (state.base !== 'political') params.set('base', state.base);
  params.set('layers', [...state.overlays].sort().join(',') || 'none');
  return `?${params.toString()}`;
}

export function periodOf(
  state: AtlasState,
  periods: readonly PeriodView[],
): PeriodView | undefined {
  return periods.find((period) => period.slug === state.slug);
}

/** Geometry only has to be refetched when the period moves or a data layer wakes up. */
export function needsGeometry(previous: AtlasState, next: AtlasState): boolean {
  if (previous.slug !== next.slug) return true;
  const woke = (key: OverlayKey): boolean =>
    next.overlays.includes(key) && !previous.overlays.includes(key);
  return woke('boundaries') || woke('capitals');
}

export function isSameState(a: AtlasState, b: AtlasState): boolean {
  return (
    a.slug === b.slug &&
    a.base === b.base &&
    a.overlays.length === b.overlays.length &&
    a.overlays.every((overlay, index) => overlay === b.overlays[index])
  );
}

export function withOverlay(
  overlays: readonly OverlayKey[],
  overlay: OverlayKey,
  enabled: boolean,
): OverlayKey[] {
  const rest = overlays.filter((key) => key !== overlay);
  return enabled ? [...rest, overlay] : rest;
}
