/**
 * Measures the files the atlas claims to show, so the UI can describe them
 * honestly instead of asserting provenance in prose.
 *
 * Emits src/generated/geo-manifest.json:
 *   - per data file: feature count, byte size, sha256, bounding box
 *   - duplicate detection, because "1980" being byte-identical to "1960" is
 *     exactly the kind of silent lie this project should surface, not hide
 *
 * Exits non-zero when src/lib/periods.ts points at a file that isn't there.
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { periods } from '../src/lib/periods.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(root, '..');
const dataDir = path.join(projectRoot, 'public/data');
const outFile = path.join(projectRoot, 'src/generated/geo-manifest.json');
// Model property -> directory under public/data.
const LAYER_DIRS = { boundaries: 'boundaries', capitals: 'capital' };
const EXTRA_DIRS = ['trade', 'urban', 'production'];

function walkCoordinates(node, bbox) {
  if (!Array.isArray(node)) return;
  if (typeof node[0] === 'number' && typeof node[1] === 'number') {
    const [lng, lat] = node;
    if (lng < bbox[0]) bbox[0] = lng;
    if (lat < bbox[1]) bbox[1] = lat;
    if (lng > bbox[2]) bbox[2] = lng;
    if (lat > bbox[3]) bbox[3] = lat;
    return;
  }
  for (const child of node) walkCoordinates(child, bbox);
}

function measure(relativeStem, raw) {
  const collection = JSON.parse(raw);
  const features = collection.features ?? [];
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const feature of features) {
    if (feature?.geometry) walkCoordinates(feature.geometry.coordinates, bbox);
  }
  return {
    features: features.length,
    bytes: Buffer.byteLength(raw),
    sha256: createHash('sha256').update(raw).digest('hex').slice(0, 16),
    bbox: Number.isFinite(bbox[0]) ? bbox : null,
    geometryTypes: [...new Set(features.map((f) => f?.geometry?.type).filter(Boolean))].sort(),
  };
}

async function readLayer(layer) {
  const dir = path.join(dataDir, layer);
  let entries;
  try {
    entries = await import('node:fs/promises').then((fs) => fs.readdir(dir));
  } catch {
    return {};
  }
  const files = {};
  for (const name of entries.filter((n) => n.endsWith('.geojson')).sort()) {
    const raw = await readFile(path.join(dir, name), 'utf8');
    files[`${layer}/${name.replace(/\.geojson$/, '')}`] = measure(name, raw);
  }
  return files;
}

const files = {};
for (const dir of [...new Set([...Object.values(LAYER_DIRS), ...EXTRA_DIRS])]) {
  Object.assign(files, await readLayer(dir));
}

// Anything the model references must exist; a typo here used to mean a period
// that silently rendered an empty map.
const problems = [];
for (const period of periods) {
  for (const layer of ['boundaries', 'capitals']) {
    const source = period[layer];
    if (!source.file) continue;
    const key = `${LAYER_DIRS[layer]}/${source.file}`;
    if (!files[key]) {
      problems.push(`${period.slug}: ${layer} file "${source.file}" does not exist`);
    }
  }
}
if (problems.length) {
  console.error('atlas-manifest: the historical model references missing data');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

// Group identical files so the UI can say "this is the same file as 1960"
// rather than trusting a hand-written note.
const byHash = new Map();
for (const [key, info] of Object.entries(files)) {
  const group = byHash.get(info.sha256) ?? [];
  group.push(key);
  byHash.set(info.sha256, group);
}
const duplicates = [...byHash.values()]
  .filter((group) => group.length > 1)
  .map((group) => group.sort());

const manifest = {
  generatedAt: new Date().toISOString(),
  files,
  duplicates,
};

await writeFile(outFile, `${JSON.stringify(manifest, null, 2)}\n`);

const total = Object.values(files).reduce((sum, info) => sum + info.bytes, 0);
console.log(
  `atlas-manifest: ${Object.keys(files).length} files, ${(total / 1_048_576).toFixed(1)} MB measured`,
);
for (const group of duplicates) {
  console.warn(`atlas-manifest: identical files: ${group.join(' == ')}`);
}
