import atomsJson from '../generated/atoms.json';
import { atomId, atomRefsFor, type Atom } from './atoms';

/**
 * Joins the editorial selection to the fetched atoms.
 *
 * A period that names an article the snapshot does not carry is a build error,
 * not an empty card — the same rule the geometry follows.
 */

const atoms = atomsJson.atoms as Record<string, Atom>;

export function atomsForPeriod(slug: string): Atom[] {
  return atomRefsFor(slug).map((ref) => {
    const id = atomId(ref.title);
    const atom = atoms[id];
    if (!atom) {
      throw new Error(
        `No atom for "${ref.title}" (needed by ${slug}). Run: node scripts/fetch-atoms.mjs`,
      );
    }
    return atom;
  });
}

export function atomById(id: string): Atom | undefined {
  return atoms[id];
}

export const atomStats = {
  count: Object.keys(atoms).length,
  source: atomsJson.source,
  license: atomsJson.license,
};
