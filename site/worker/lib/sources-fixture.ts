// The property sites of the tests: five made-up ones, in the place of those that sources.ts lists. A test then says the same whichever
// sites this program has a reader for, and with none. lib/testdb.ts puts them there for every test that has a database; a test
// without one that names a site imports this file itself. sources.test.ts alone holds the real list.

import { BY_MAIL, REGISTRY, SOURCE_LABEL, SOURCES, UNCOUNTED, type Source } from './sources.ts';

const REAL = [...REGISTRY];
/** What sources.ts itself lists, names and labels: for a test that none of them is shown. */
export const LISTED: string[] = REAL.flatMap((s) => [s.name, s.label]);

/** One for each way in which a site differs: some of its ads lack a fact for a reason, no run can count its ads, and its ads come by mail. */
const MADE_UP: Source[] = [
  { name: 'site-a', label: 'Site A', gives: { lat: 89, build_year: 70 } },
  { name: 'site-b', label: 'Site B', gives: { lat: 80 } },
  { name: 'site-c', label: 'Site C', gives: { condition: 53, floor: 78 } },
  { name: 'site-d', label: 'Site D', uncounted: true },
  { name: 'site-e', label: 'Site E', by_mail: true, uncounted: true },
];

const put = <T>(list: T[], its: T[]) => void list.splice(0, list.length, ...its);
function list(its: Source[]) {
  put(REGISTRY, its);
  put(SOURCES, its.map((s) => s.name));
  put(BY_MAIL, its.filter((s) => s.by_mail).map((s) => s.name));
  put(UNCOUNTED, its.filter((s) => s.uncounted).map((s) => s.name));
  for (const name of Object.keys(SOURCE_LABEL)) delete SOURCE_LABEL[name];
  for (const s of its) SOURCE_LABEL[s.name] = s.label;
}
list(MADE_UP);
/** The sites as sources.ts lists them, put back: for a test over ads that were really read. */
export const asListed = () => list(REAL);
