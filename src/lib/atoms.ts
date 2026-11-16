/**
 * Atoms.
 *
 * The atlas no longer carries prose it wrote. Each period names a handful of
 * public articles, and the page is composed from them at build time. Selection
 * is the editorial act; the words are Wikipedia's, cited by revision.
 *
 * Every atom records the revision it came from, so a reader can see exactly
 * what was quoted and check whether it still says that.
 */

export interface AtomRef {
  /** Wikipedia article title, or the exact page name. */
  title: string;
  /** Why this article is here, in one clause. */
  role: string;
}

export interface Atom extends AtomRef {
  id: string;
  extract: string;
  /** Wikipedia page URL. */
  url: string;
  /** Permalink to the exact revision the extract was taken from. */
  revisionUrl: string;
  revision: number;
  /** The article's timestamp for that revision. */
  revisedAt: string;
  retrievedAt: string;
  license: 'CC BY-SA 4.0';
}

/** The editorial act: which public articles make up each period. */
export const PERIOD_ATOMS: Record<string, AtomRef[]> = {
  'late-feudal': [
    { title: 'Late Middle Ages', role: 'the period itself' },
    { title: 'Guild', role: 'who controlled craft production' },
    { title: 'Hanseatic League', role: 'the trade network north of the Alps' },
  ],
  'early-modern': [
    { title: 'Early modern period', role: 'the period itself' },
    { title: 'Ottoman Empire', role: 'the eastern frontier' },
    { title: 'Habsburg monarchy', role: 'the dynasty consolidating the west' },
  ],
  mercantile: [
    { title: 'Mercantilism', role: 'the economic doctrine' },
    { title: 'Dutch East India Company', role: 'the chartered company form' },
    { title: 'Habsburg monarchy', role: 'the empire doing the consolidating' },
  ],
  'early-industrial': [
    { title: 'Industrial Revolution', role: 'the transition' },
    { title: 'Enclosure', role: 'how rural labour was freed' },
    { title: 'Steam engine', role: 'what changed the geography' },
  ],
  'high-industrial': [
    { title: 'Second Industrial Revolution', role: 'the later phase' },
    { title: 'Austro-Hungarian Compromise of 1867', role: 'the Dual Monarchy' },
    { title: 'History of rail transport', role: 'how distance collapsed' },
  ],
  imperial: [
    { title: 'New Imperialism', role: 'the outward expansion' },
    { title: 'Austria-Hungary', role: 'the polity the map shows' },
    { title: 'Causes of World War I', role: 'what the integration was building toward' },
  ],
  interwar: [
    { title: 'Interwar period', role: 'the period itself' },
    { title: 'Treaty of Trianon', role: 'the border redrawing' },
    { title: 'Great Depression', role: 'the economic collapse' },
  ],
  'cold-war': [
    { title: 'Cold War', role: 'the division' },
    { title: 'Iron Curtain', role: 'the boundary made visible' },
    { title: 'Eastern Bloc', role: 'the command economies' },
  ],
};

export function atomId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function atomRefsFor(slug: string): AtomRef[] {
  return PERIOD_ATOMS[slug] ?? [];
}

/** Every distinct article the atlas composes from. */
export function allAtomRefs(): AtomRef[] {
  const seen = new Map<string, AtomRef>();
  for (const refs of Object.values(PERIOD_ATOMS)) {
    for (const ref of refs) seen.set(ref.title, ref);
  }
  return [...seen.values()];
}
