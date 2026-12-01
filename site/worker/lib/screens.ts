// The screens of Same home?'s stack: one question an address. Where
// two or more pairs that wait are between homes at one address, they are one screen, asked side by
// side (building.ts); every other pair is a screen of its own. Worked out with the pairs that wait
// (same.ts waitingState), from one row a pair, so the stack and its count cost nothing more.

/** One screen of the stack: one pair, or the pairs that wait at one address (`at`, its building key)
 *  and how many homes it shows side by side (`homes`; a pair's own screen, its two). */
export interface Screen { pairs: number[]; at: string | null; homes: number }

/** The pairs that wait, the oldest first, and the screens of the stack they make. Every count of
 *  Same home? he sees (the rail, Settings, his answers, the row on Today, "1 of 138" in the stack)
 *  counts the screens, from this one read (screens, for the stack and the
 *  rail alike), so no two disagree; the pairs are for which of them a page is about. `about`: by the id of
 *  a home, the pairs its page tells of: those that wait and those he said are two homes, where an ad they name is in it now. */
export interface Waiting { ids: number[]; screens: Screen[]; about: Record<string, number[]> }
/** Nothing waits: what a page draws for someone who is never asked. */
export const NOTHING_WAITS: Waiting = { ids: [], screens: [], about: {} };

/** How many screens wait: the one number beside Same home? wherever it is drawn. */
export const screensWaiting = (w: Waiting): number => w.screens.length;

/** "1 question to answer", "138 questions to answer": what waits in Same home?, said in words
 *  (Settings, his answers). A screen is one question, a pair's or an address's. */
export function checkWords(w: Waiting): string {
  const n = screensWaiting(w);
  return n === 1 ? '1 question to answer' : `${n} questions to answer`;
}

/** A pair that waits, as the screens read it: the building of the two homes it was raised between
 *  (`ba`, `bb`), and the home each side's ads are in now (`ha`, `hb`), with how many homes those are (`na`, `nb`). */
export interface ScreenRow { id: number; ba: string | null; bb: string | null; ha: string | null; na: number; hb: string | null; nb: number }

/** The most homes one address's screen shows side by side; an address with more keeps the pairs' own screens. */
export const MOST_COLUMNS = 16;

/** A pair an address's screen can ask: raised between two homes at one address, each side's ads in one home, two homes. */
export const askedAt = (r: ScreenRow): boolean =>
  r.ba !== null && r.ba === r.bb && Number(r.na) === 1 && Number(r.nb) === 1 && r.ha !== null && r.hb !== null && r.ha !== r.hb;

/** The screens, in the order of the pairs that wait (the oldest first): an address with two or more
 *  pairs it can ask, and at most MOST_COLUMNS homes, is one screen where its first pair stands. */
export function screensFrom(waiting: number[], rows: ScreenRow[]): Screen[] {
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const at = new Map<string, { pairs: number[]; homes: Set<string> }>();
  for (const id of waiting) {
    const r = byId.get(id);
    if (!r || !askedAt(r)) continue;
    const g = at.get(r.ba!) ?? { pairs: [], homes: new Set<string>() };
    g.pairs.push(id);
    g.homes.add(r.ha!).add(r.hb!);
    at.set(r.ba!, g);
  }
  const out: Screen[] = [];
  const shown = new Set<string>();
  for (const id of waiting) {
    const r = byId.get(id);
    const g = r && askedAt(r) ? at.get(r.ba!) : undefined;
    if (r && g && g.pairs.length >= 2 && g.homes.size <= MOST_COLUMNS) {
      if (!shown.has(r.ba!)) { shown.add(r.ba!); out.push({ pairs: g.pairs, at: r.ba!, homes: g.homes.size }); }
    } else out.push({ pairs: [id], at: null, homes: 2 });
  }
  return out;
}

/** How many screens the stack holds, seen from `place` with pair `pair` or the address `at` on
 *  screen: the ones answered on the way there, and the ones that wait now, the one shown counted once. */
export function stackCount(place: number, screens: Screen[], shown: { pair?: number | null; at?: string | null }): number {
  const waits = screens.some((s) => (shown.at ? s.at === shown.at : shown.pair != null && s.pairs.includes(shown.pair)));
  return place - 1 + screens.length + (waits ? 0 : 1);
}
