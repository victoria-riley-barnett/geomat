/**
 * Fetches the public atoms the atlas composes from.
 *
 * Wikipedia's REST summary gives an extract plus the revision it came from, so
 * every quoted sentence has a permalink. The result is written to
 * src/generated/atoms.json and committed: a build that cannot reach the network
 * still produces a page, and the diff shows when an article changed.
 *
 *   node scripts/fetch-atoms.mjs
 *   node scripts/fetch-atoms.mjs --refresh   # refetch even if present
 */
import { writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { allAtomRefs, atomId } from '../src/lib/atoms.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../src/generated/atoms.json');
const refresh = process.argv.includes('--refresh');

// Wikimedia asks for a descriptive User-Agent with a contact route.
const UA = 'geomat-atlas/0.1 (historical border atlas; victoria.022@proton.me)';

const existing = await readFile(out, 'utf8')
  .then((text) => JSON.parse(text))
  .catch(() => null);

const atoms = {};
const failures = [];

for (const ref of allAtomRefs()) {
  const id = atomId(ref.title);
  const previous = existing?.atoms?.[id];
  if (previous && !refresh) {
    atoms[id] = previous;
    continue;
  }

  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ref.title)}`;
  try {
    const response = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (!response.ok) {
      failures.push(`${ref.title}: HTTP ${response.status}`);
      continue;
    }
    const page = await response.json();
    if (!page.extract) {
      failures.push(`${ref.title}: no extract (${page.type ?? 'unknown'})`);
      continue;
    }
    atoms[id] = {
      id,
      title: page.title,
      role: ref.role,
      extract: page.extract,
      url: page.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(ref.title)}`,
      revisionUrl: `https://en.wikipedia.org/w/index.php?oldid=${page.revision}`,
      revision: Number(page.revision),
      revisedAt: page.timestamp,
      retrievedAt: new Date().toISOString(),
      license: 'CC BY-SA 4.0',
    };
  } catch (error) {
    failures.push(`${ref.title}: ${error.message}`);
  }
}

const missing = allAtomRefs().filter((ref) => !atoms[atomId(ref.title)]);
if (missing.length > 0) {
  console.error(`fetch-atoms: ${missing.length} article(s) did not resolve`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

const changed = Object.values(atoms).filter(
  (atom) => existing?.atoms?.[atom.id]?.revision !== atom.revision,
).length;

await writeFile(
  out,
  `${JSON.stringify(
    {
      source: 'en.wikipedia.org',
      license: 'CC BY-SA 4.0',
      note: 'Composed at build time from Wikipedia article summaries, cited by revision.',
      atoms,
    },
    null,
    2,
  )}\n`,
);

console.log(`fetch-atoms: ${Object.keys(atoms).length} atoms, ${changed} changed → src/generated/atoms.json`);
