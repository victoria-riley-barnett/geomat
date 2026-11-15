import manifest from '../generated/geo-manifest.json';
import { periods, type LayerSource, type Period, type ProvenanceKind } from './periods';

export interface FileFacts {
  features: number;
  bytes: number;
  sha256: string;
  bbox: [number, number, number, number] | null;
  geometryTypes: string[];
}

export interface LayerView {
  layer: 'boundaries' | 'capitals';
  file: string | null;
  kind: ProvenanceKind;
  source: string;
  note?: string;
  /** Where the browser should fetch this geometry from. */
  url: string | null;
  facts: FileFacts | null;
  /** Other periods that ship the exact same bytes under a different year. */
  identicalTo: string[];
}

export interface PeriodView {
  slug: string;
  year: number;
  label: string;
  summary: string;
  boundaries: LayerView;
  capitals: LayerView;
}

const files = manifest.files as unknown as Record<string, FileFacts>;
const duplicates = manifest.duplicates as string[][];

const LAYER_DIR: Record<LayerView['layer'], string> = {
  boundaries: 'boundaries',
  capitals: 'capital',
};

/** Boundaries keep 3 decimal places (~110 m); capitals 4 (~11 m). */
const PRECISION: Record<LayerView['layer'], number> = {
  boundaries: 3,
  capitals: 4,
};

function identicalTo(key: string): string[] {
  const group = duplicates.find((members) => members.includes(key));
  return group ? group.filter((member) => member !== key).map((member) => member.split('/')[1] ?? member) : [];
}

function layerView(layer: LayerView['layer'], source: LayerSource): LayerView {
  const key = source.file ? `${LAYER_DIR[layer]}/${source.file}` : null;
  const facts = key ? (files[key] ?? null) : null;
  return {
    layer,
    file: source.file,
    kind: source.file && facts ? source.kind : 'absent',
    source: source.source,
    note: source.note,
    url: key && facts ? `/api/geo/${key}.geojson?decimals=${PRECISION[layer]}` : null,
    facts,
    identicalTo: key ? identicalTo(key) : [],
  };
}

export function toView(period: Period): PeriodView {
  return {
    slug: period.slug,
    year: period.year,
    label: period.label,
    summary: period.summary,
    boundaries: layerView('boundaries', period.boundaries),
    capitals: layerView('capitals', period.capitals),
  };
}

export const periodViews: PeriodView[] = periods.map(toView);

export function viewBySlug(slug: string): PeriodView | undefined {
  return periodViews.find((view) => view.slug === slug);
}

export function viewByYear(year: number): PeriodView | undefined {
  return periodViews.find((view) => view.year === year);
}

/** Look up a layer by its manifest key, e.g. "boundaries/1914" or "capital/1980". */
export function layerViewByKey(key: string): LayerView | undefined {
  for (const period of periodViews) {
    for (const layer of [period.boundaries, period.capitals]) {
      if (layer.file && `${LAYER_DIR[layer.layer]}/${layer.file}` === key) return layer;
    }
  }
  return undefined;
}

export const manifestSummary = {
  generatedAt: manifest.generatedAt,
  fileCount: Object.keys(files).length,
  totalBytes: Object.values(files).reduce((sum, facts) => sum + facts.bytes, 0),
  duplicateGroups: duplicates,
};

export function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}
