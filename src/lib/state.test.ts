import { describe, expect, it } from 'vitest';
import type { PeriodView } from './atlas-data';
import {
  isSameState,
  needsGeometry,
  periodOf,
  readState,
  withOverlay,
  writeState,
} from './state';

const period = (slug: string, year: number): PeriodView =>
  ({ slug, year }) as unknown as PeriodView;

const periods = [period('late-feudal', 1450), period('imperial', 1914), period('cold-war', 1980)];

const defaults = ['boundaries', 'capitals'] as const;

describe('atlas state', () => {
  it('falls back to the server-rendered period when the URL is bare', () => {
    const state = readState(new URL('https://x.test/'), periods, 'cold-war', defaults);
    expect(state).toEqual({ slug: 'cold-war', base: 'political', overlays: ['boundaries', 'capitals'] });
  });

  it('lets a shared link beat the server-rendered default', () => {
    const state = readState(
      new URL('https://x.test/?period=1914&base=night&layers=boundaries'),
      periods,
      'cold-war',
      defaults,
    );
    expect(state).toEqual({ slug: 'imperial', base: 'night', overlays: ['boundaries'] });
  });

  it('treats layers=none as no overlays rather than as absent', () => {
    expect(readState(new URL('https://x.test/?layers=none'), periods, 'cold-war', defaults).overlays).toEqual([]);
  });

  it('ignores a period that is not in the model', () => {
    expect(readState(new URL('https://x.test/?period=1666'), periods, 'cold-war', defaults).slug).toBe('cold-war');
  });

  it('writes a round-trippable query string, leaving defaults out', () => {
    const state = readState(
      new URL('https://x.test/?period=1914&base=atlas&layers=relief,boundaries'),
      periods,
      'cold-war',
      defaults,
    );
    const query = writeState(state, periods);
    expect(query).toBe('?period=1914&base=atlas&layers=boundaries%2Crelief');

    const again = readState(new URL(`https://x.test/${query}`), periods, 'cold-war', defaults);
    expect(again).toEqual(state);
  });

  it('serialises an empty overlay set as layers=none', () => {
    const query = writeState({ slug: 'cold-war', base: 'political', overlays: [] }, periods);
    expect(query).toBe('?period=1980&layers=none');
  });

  it('refetches geometry only when the period moves or a data layer wakes', () => {
    const base = { slug: 'imperial', base: 'political', overlays: ['boundaries'] } as const;

    expect(needsGeometry(base, { ...base, slug: 'interwar' })).toBe(true);
    expect(needsGeometry(base, { ...base, overlays: ['boundaries', 'capitals'] })).toBe(true);
    expect(needsGeometry(base, { ...base, overlays: ['boundaries', 'relief'] })).toBe(false);
    expect(needsGeometry(base, { ...base, overlays: [] })).toBe(false);
    expect(needsGeometry(base, { ...base, base: 'night' })).toBe(false);
  });

  it('compares states by value, not identity', () => {
    const a = { slug: 'imperial', base: 'night', overlays: ['boundaries', 'relief'] } as const;
    expect(isSameState(a, { ...a, overlays: ['boundaries', 'relief'] })).toBe(true);
    expect(isSameState(a, { ...a, overlays: ['relief', 'boundaries'] })).toBe(false);
  });

  it('toggles an overlay without disturbing the order of the others', () => {
    const start = ['boundaries', 'capitals'] as const;
    expect(withOverlay(start, 'relief', true)).toEqual(['boundaries', 'capitals', 'relief']);
    expect(withOverlay(start, 'boundaries', false)).toEqual(['capitals']);
    expect(withOverlay(start, 'boundaries', true)).toEqual(['capitals', 'boundaries']);
  });

  it('resolves the period a state points at', () => {
    expect(periodOf({ slug: 'imperial', base: 'night', overlays: [] }, periods)?.year).toBe(1914);
    expect(periodOf({ slug: 'nope', base: 'night', overlays: [] }, periods)).toBeUndefined();
  });
});
