/**
 * The historical model for the atlas.
 *
 * This file is the single source of truth for what each period *claims* to
 * show. Anything measured about the underlying files (feature counts, extents,
 * hashes) lives in `src/generated/geo-manifest.json`, produced by
 * `scripts/atlas-manifest.mjs`, so that a claim and its evidence cannot drift.
 */

export type ProvenanceKind = 'dataset' | 'estimate' | 'proxy' | 'absent';

export interface LayerSource {
  /** File stem under `public/data/<layer>/`, or null when nothing covers this period. */
  file: string | null;
  kind: ProvenanceKind;
  /** Citation shown to the reader. */
  source: string;
  /** Why this file stands in for this period, when it is not the period's own. */
  note?: string;
}

export interface Period {
  slug: string;
  year: number;
  label: string;
  /** One line, for the scrubber and meta description. */
  summary: string;
  boundaries: LayerSource;
  gdp: LayerSource;
}

export interface Camera {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

/** Central Europe: the region the narratives argue about. */
export const DEFAULT_CAMERA: Camera = {
  center: [16.9, 47.6],
  zoom: 4.9,
  pitch: 0,
  bearing: 0,
};

const CSHAPES = 'CShapes 2.0 (Weidmann, Rod & Weidmann) — historical state boundaries';
const EURATLAS = 'EurAtlas / GEODATA world-1500, normalised to the CShapes schema';

export const periods: Period[] = [
  {
    slug: 'late-feudal',
    year: 1450,
    label: 'Late Feudalism',
    summary: 'Fragmented sovereignty over agrarian manors and chartered guild cities.',
    boundaries: {
      file: '1450',
      kind: 'dataset',
      source: EURATLAS,
      note: 'The earliest political map in the set. Coastlines are reliable; interior borders are editorial.',
    },
    gdp: {
      file: '1450',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'early-modern',
    year: 1550,
    label: 'Early Modern',
    summary: 'The Ottoman–Habsburg frontier hardens along river and mountain lines.',
    boundaries: {
      file: '1450',
      kind: 'proxy',
      source: EURATLAS,
      note: 'No 1550 survey exists in this set. Shown: 1450, a century before the period.',
    },
    gdp: {
      file: '1550',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'mercantile',
    year: 1700,
    label: 'Mercantile Era',
    summary: 'Mercantilist empires route colonial wealth through chartered ports.',
    boundaries: {
      file: '1650',
      kind: 'proxy',
      source: CSHAPES,
      note: 'No 1700 survey exists in this set. Shown: 1650, fifty years before the period.',
    },
    gdp: {
      file: '1700',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'early-industrial',
    year: 1800,
    label: 'Early Industrial Revolution',
    summary: 'Steam, coalfields and rural proletarianisation redraw the economic map.',
    boundaries: {
      file: '1815',
      kind: 'proxy',
      source: CSHAPES,
      note: 'No 1800 survey exists in this set. Shown: 1815, the post-Napoleonic settlement.',
    },
    gdp: {
      file: '1800',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'high-industrial',
    year: 1870,
    label: 'High Industrial Era',
    summary: 'Railways dissolve distance; the Dual Monarchy consolidates a single market.',
    boundaries: {
      file: '1880',
      kind: 'proxy',
      source: CSHAPES,
      note: 'No 1870 survey exists in this set. Shown: 1880, a decade after the Ausgleich.',
    },
    gdp: {
      file: '1870',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'imperial',
    year: 1914,
    label: 'High Imperialism',
    summary: 'Peak imperial integration, and the fragility that comes with it.',
    boundaries: { file: '1914', kind: 'dataset', source: CSHAPES },
    gdp: {
      file: '1914',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'interwar',
    year: 1938,
    label: 'Interwar Period',
    summary: 'New borders cut trade routes that had been built to ignore them.',
    boundaries: { file: '1938', kind: 'dataset', source: CSHAPES },
    gdp: {
      file: '1938',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
  {
    slug: 'cold-war',
    year: 1980,
    label: 'Cold War Division',
    summary: 'Command and welfare capitalism organise the same geography against each other.',
    boundaries: {
      file: '1980',
      kind: 'proxy',
      source: CSHAPES,
      note: 'The 1980 file in this repository is byte-identical to 1960. Shown: 1960 borders.',
    },
    gdp: {
      file: '1980',
      kind: 'estimate',
      source: 'Maddison Project Database 2023 — GDP per capita, 1990 international dollars',
      note: 'Nearest observation within 30 years; each point names the year its value belongs to.',
    },
  },
];

export const DEFAULT_PERIOD_SLUG = 'cold-war';

export function periodBySlug(slug: string): Period | undefined {
  return periods.find((p) => p.slug === slug);
}

export function periodByYear(year: number): Period | undefined {
  return periods.find((p) => p.year === year);
}

export function neighbours(slug: string): { previous?: Period; next?: Period } {
  const index = periods.findIndex((p) => p.slug === slug);
  return { previous: periods[index - 1], next: periods[index + 1] };
}
