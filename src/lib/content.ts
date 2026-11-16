import { DEFAULT_CAMERA } from './periods';
import { periodViews } from './atlas-data';
import type { BaseKey, OverlayKey } from './lenses';

/** The JSON the island boots from. */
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
