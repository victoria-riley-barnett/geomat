/** Which basemap and which data layers can be switched independently. */

export type BaseKey = 'political' | 'atlas' | 'night';
export type OverlayKey = 'boundaries' | 'capitals' | 'relief';

export const BASEMAPS: { key: BaseKey; label: string; hint: string }[] = [
  { key: 'political', label: 'Political', hint: 'OpenFreeMap Liberty — labelled states and roads' },
  { key: 'atlas', label: 'Atlas', hint: 'OpenFreeMap Positron — muted, for reading overlays' },
  { key: 'night', label: 'Night', hint: 'OpenFreeMap Dark — high contrast for data' },
];

export const OVERLAYS: { key: OverlayKey; label: string; hint: string }[] = [
  { key: 'boundaries', label: 'Borders', hint: 'Historical state boundaries for the selected period' },
  { key: 'capitals', label: 'GDP', hint: 'World Bank GDP, current US$, sized on a log scale. Only years we have a measurement for.' },
  { key: 'relief', label: 'Relief', hint: 'Hillshade from Mapzen terrarium elevation tiles' },
];

export const DEFAULT_BASE: BaseKey = 'political';
export const DEFAULT_OVERLAYS: OverlayKey[] = ['boundaries', 'capitals'];

export function parseBase(value: string | null): BaseKey {
  return BASEMAPS.some((basemap) => basemap.key === value) ? (value as BaseKey) : DEFAULT_BASE;
}

export function parseOverlays(value: string | null): OverlayKey[] {
  if (!value) return DEFAULT_OVERLAYS;
  if (value === 'none') return [];
  const requested = value.split(',').filter(Boolean);
  return OVERLAYS.filter((overlay) => requested.includes(overlay.key)).map((overlay) => overlay.key);
}
