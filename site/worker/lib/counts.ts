// What a change of The search does to a hunt's homes, counted, from one function: who leaves the search and who comes in,
// by its postcodes, type, price and bedrooms as by its places' limits, and who is judged again. The Worker runs it for the
// page at rest and for a Save; the page embeds it by its source, as map/place-client.ts embeds the map's kit, so a draft is
// counted on the phone by the very function the tests run.
//
// So `countsFor` reads nothing outside its own body: the search's rule, the judges' km, which hunt is from before places and a limit's edge
// are written in it again (inside.ts outside; lib/places.ts judgesKm, fromBefore and pastLimit, which the tests hold it
// to). No template literal in it spans lines, and no string in it holds a comment's marks: the page sends it with its
// lines trimmed (lean). Bundled, it calls the bundler's `__name` for its inner functions' names (esbuild's keepNames,
// which wrangler turns on): the page defines it before the source, as map/place-client.ts PLACE_SCRIPT does.

import type { Place, Point } from './places.ts';

/** One home of a hunt's kept list (numbers.ts searchHomes): [id, lat, lon, price, postcode, bedrooms, type, its verdict's
 *  stage (0 none, 1 screen, 2 assess, 3 final), its tier (0 none, 1 no, 2 maybe, 3 opportunity), and 1 when that verdict
 *  is the ride rule's No]. The pin is the home's own: a home pinned only by an ad has none here, as on both sides' edges.
 *  On the page a home's id is its place in the list. */
export type SearchHome = [string | number, number | null, number | null, number | null, string | null, number | null, string | null, 0 | 1 | 2 | 3, 0 | 1 | 2 | 3, 0 | 1];
/** No home of the list has a judge's verdict yet: before a hunt's first sweep, which its owner starts, a change costs
 *  nothing. */
export const nothingJudged = (homes: SearchHome[]): boolean => !homes.some((h) => h[7] > 0);

/** What a search asks of a home itself (store.ts Scope); null for a hunt that never set one, which asks nothing. */
export interface Asked { types: string[]; postcodes: string[]; price_min: number | null; price_max: number | null; bedrooms_min: number | null }
/** A search whole: what it asks, and its places in their order. */
export interface Side { search: Asked | null; places: Place[] }

export interface Counts {
  /** The homes in the draft's search, and how many of them have no pin of their own, which no limit leaves out. */
  total: number; noLocation: number;
  /** In the saved search and not in the draft's, in the list's order; and the opportunities among them. */
  leave: (string | number)[]; leaveOpportunities: number;
  /** In the draft's search and not in the saved; the opportunities among them; and those no judge has read (no verdict,
   *  or the ride rule's No), which the run then judges: none, for a draft with no place. */
  comeIn: (string | number)[]; comeInOpportunities: number; toJudge: number;
  /** In the draft's search, with a verdict a judge gave, whose input changes from what the judges last read (a place's
   *  `was`, while no run has read its move), and that a move saved before had not already put in line: the run judges
   *  them again. So putting a moved place back judges nobody. A home with no pin of its own too, whose input holds the
   *  places' names and no km: a rename or a change of shape judges it again, a move doesn't (one pinned only by an ad
   *  measures from that pin: a move may judge it again uncounted). With no place, nobody: the runs skip the hunt. */
  judgedAgain: (string | number)[]; judgedAgainOpportunities: number;
  /** Each home of the list: 0 in neither search, 1 in both, 2 leaves, 3 comes in. What the page's map draws. */
  moves: Uint8Array;
}

/** Each set of points a list of homes was measured to, by the points' JSON: each home's km to the nearest of them (NaN
 *  with no pin), then the index of that point. One memo serves one list of homes, for as long as it is the same. */
export type Memo = Map<string, Float64Array>;

/** What saving `draft` over `saved` does to `homes`, measuring each set of points once (`memo`, kept between calls).
 *  Besides each set's km, the memo keeps on itself what follows from them for this list of homes: each home's fields as
 *  bits; which homes each search asks for; on each set's entry, which homes each limit leaves out; and each saved side's
 *  count of the limits a home is past. So a step of the slider costs a pass of the homes. */
export function countsFor(homes: SearchHome[], saved: Side, draft: Side, memo?: Memo): Counts {
  type Entry = Float64Array & { id?: number; out?: Map<number, Uint8Array> };
  const n = homes.length;
  const table = (memo || new Map()) as Map<string, Entry> & { sides?: Map<string, Uint8Array>; asked?: Map<string, Uint8Array>; bits?: Uint8Array;
    sets?: WeakMap<object, { coords: Float64Array; entry: Entry }> };
  const sides = table.sides || (table.sides = new Map());
  const asked = table.asked || (table.asked = new Map());
  // Each set of points a call was given, by the list itself, with its coordinates then: found again without its JSON
  // while they stand.
  const given = table.sets || (table.sets = new WeakMap());
  // Each home's fields as bits, once a list: 1 a pin of its own, 4 an opportunity, 8 a verdict a judge gave, 16 no judge
  // has read it (no verdict, or the ride rule's No).
  let bits = table.bits;
  if (!bits || bits.length !== n) {
    bits = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const h = homes[i]!;
      bits[i] = (h[1] !== null && h[2] !== null ? 1 : 0) | (h[8] === 3 ? 4 : 0) | (h[7] > 0 && h[9] === 0 ? 8 : 0) | (h[7] === 0 || h[9] === 1 ? 16 : 0);
    }
    table.bits = bits;
  }
  // Which homes a search asks for, by inside.ts's rule: a field the home does not have fails nothing.
  const askedBy = (s: Asked | null): Uint8Array => {
    const key = s === null ? '' : JSON.stringify([s.types, s.postcodes, s.price_min, s.price_max, s.bedrooms_min]);
    let ok = asked.get(key);
    if (!ok) {
      ok = new Uint8Array(n);
      const pcs = new Set(s ? s.postcodes : []), known = ['house', 'apartment'];
      const types = s && s.types.length ? known.filter((t) => s.types.includes(t)) : known;
      for (let i = 0; i < n; i++) {
        const h = homes[i]!;
        ok[i] = !s || ((h[4] === null || pcs.has(h[4]))
          && (h[3] === null || ((s.price_max === null || h[3] <= s.price_max) && (s.price_min === null || h[3] >= s.price_min)))
          && (h[5] === null || s.bedrooms_min === null || h[5] >= s.bedrooms_min)
          && (h[6] === null || types.includes(h[6]))) ? 1 : 0;
      }
      asked.set(key, ok);
    }
    return ok;
  };
  const R = Math.PI / 180;
  // Each home's latitude and longitude in radians and the latitude's cosine: worked out once a call that measures.
  let rad: Float64Array | null = null;
  // Every home's km to the nearest of `points`, and which; a tie goes to the one listed first. Once a set of points. The
  // judges' km (house/judge.py _km), its parts in their order: radians first, R = 6371.0; the least h is the least km.
  const measured = (points: Place['points']): Entry => {
    const seen = given.get(points);
    if (seen && seen.coords.length === 2 * points.length && points.every((p, j) => p.lat === seen.coords[2 * j] && p.lon === seen.coords[2 * j + 1])) return seen.entry;
    const key = JSON.stringify(points.map((p) => [p.lat, p.lon]));
    const coords = new Float64Array(points.flatMap((p) => [p.lat, p.lon]));
    const kept = table.get(key);
    if (kept) { given.set(points, { coords, entry: kept }); return kept; }
    if (!rad) {
      rad = new Float64Array(3 * n);
      for (let i = 0; i < n; i++) {
        const lat = homes[i]![1], lon = homes[i]![2];
        if (lat === null || lon === null) { rad[3 * i] = NaN; continue; }
        rad[3 * i] = lat * R; rad[3 * i + 1] = lon * R; rad[3 * i + 2] = Math.cos(lat * R);
      }
    }
    const m = points.length, la = new Float64Array(m), lo = new Float64Array(m), co = new Float64Array(m);
    for (let j = 0; j < m; j++) { la[j] = points[j]!.lat * R; lo[j] = points[j]!.lon * R; co[j] = Math.cos(la[j]!); }
    const t: Entry = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) {
      const la1 = rad[3 * i]!, lo1 = rad[3 * i + 1]!, c1 = rad[3 * i + 2]!;
      if (Number.isNaN(la1)) { t[i] = NaN; t[n + i] = -1; continue; }
      let best = Infinity, at = 0;
      for (let j = 0; j < m; j++) {
        const h = Math.sin((la[j]! - la1) / 2) ** 2 + c1 * co[j]! * Math.sin((lo[j]! - lo1) / 2) ** 2;
        if (h < best) { best = h; at = j; }
      }
      t[i] = 2 * 6371.0 * Math.asin(Math.sqrt(best)); t[n + i] = at;
    }
    t.id = table.size;
    table.set(key, t);
    given.set(points, { coords, entry: t });
    return t;
  };
  // Which homes a limit leaves out of a set's: its km, as the judges read it at 0,1 km, more than the limit. No pin, never.
  const outBy = (t: Entry, limit: number): Uint8Array => {
    const out = t.out || (t.out = new Map());
    let o = out.get(limit);
    if (!o) {
      o = new Uint8Array(n);
      for (let i = 0; i < n; i++) o[i] = t[i]! > limit + 0.05 ? 1 : 0;
      out.set(limit, o);
    }
    return o;
  };
  // A hunt from before places: by `added`, exactly the two places made of it then, the first all public stations, the second
  // the run's city centres, each once, whatever their names and limits. The centres stand here by their cities' names.
  const CENTRES = ['51.2213,4.3997', '51.2085,3.2247', '50.8467,4.3524', '51.0545,3.7219', '50.9295,5.3376', '50.8279,3.2649', '50.8789,4.701',
    '51.0282,4.4803'];
  // Which of the two places of a hunt from before places these locations could be (places.ts olderKind).
  const kindOf = (points: Point[]): string | null => {
    const at = points.map((p) => p.lat + ',' + p.lon);
    return !at.length ? null : points.every((p) => p.from === 'station') ? 'pl_station'
      : new Set(at).size === at.length && at.every((c) => CENTRES.includes(c)) ? 'pl_centre' : null;
  };
  const sideOf = (places: Place[], judged?: boolean) => {
    const sets = places.map((p) => measured(p.points));
    // Where the judges read each place: its points; on the judges' side of what is saved, where they last read one moved
    // since that no run has read yet (`was`).
    const pts = places.map((p) => (judged && p.was ? p.was : p.points));
    const reads = pts.map((q, k) => (q === places[k]!.points ? sets[k]! : measured(q)));
    const byAdded = places.map((_, k) => k).sort((x, y) => places[x]!.added - places[y]!.added);
    const first = pts[byAdded[0]!], second = pts[byAdded[1]!];
    const older = places.length === 2 && places[byAdded[0]!]!.id === 'pl_station' && places[byAdded[1]!]!.id === 'pl_centre'
      && kindOf(first!) === 'pl_station' && kindOf(second!) === 'pl_centre';
    // What a home's input reads of the places beside their km (tenths): of a hunt from before places the nearest station and the nearest
    // city centre; in the places shape, by `added`, each place's name, and the nearest location of a place of several; a
    // home with no pin, no nearest. `same` names all a key may differ by: two sides alike in
    // it judge nobody again.
    const read = byAdded;
    const same = (older ? 'T' : 'P') + read.map((k) => '\n' + (older ? '' : places[k]!.name) + '\n' + reads[k]!.id + '\n'
      + pts[k]!.map((p) => p.name).join('\n')).join('');
    const key = (i: number): string => {
      let s = older ? 'T' : 'P';
      for (const k of read) {
        const q = pts[k]!, nearest = q[reads[k]![n + i]!];
        s += '|' + (older ? '' : places[k]!.name);
        // Match _around_places in house/judge.py. Without a pin, changing the number of locations adds no nearest name.
        s += '|' + (older || q.length > 1 ? nearest?.name ?? '' : '');
      }
      return s;
    };
    // Its km to each place, in the same order, in tenths; NaN with no pin.
    const tenths = (i: number): number[] => read.map((k) => Math.round(reads[k]![i]! * 10));
    const limits = places.flatMap((p, k) => (p.limitKm === null ? [] : [{ set: sets[k]!, limit: p.limitKm, tag: sets[k]!.id + '@' + p.limitKm }]));
    return { sets, same, key, tenths, limits };
  };
  // Whether a home read on one side is judged again on the other, as the run has it (house/judge.py judged_on): another
  // name or nearest, or a km more than 0,1 apart. A km that moves by 0,1 alone judges nobody again (KM_APART).
  const apart = (x: ReturnType<typeof sideOf>, y: ReturnType<typeof sideOf>, i: number): boolean => {
    if (x.key(i) !== y.key(i)) return true;
    const p = x.tenths(i), q = y.tenths(i);
    return p.some((t, k) => Math.abs(t - q[k]!) > 1);
  };
  // As a Save has it (numbers.ts cleanPlaces): a place added at the very locations of one the draft leaves out keeps that one's id and
  // turn of adding, and one of the kind that is missing beside the other of the two, and named as it was, takes the missing id (places.ts OLDER_NAMES).
  const spots = (p: Place) => p.points.map((q) => q.lat + ',' + q.lon).sort().join(';');
  const out = saved.places.filter((p) => !draft.places.some((q) => q.id === p.id));
  const has = saved.places.filter((p) => (p.id === 'pl_station' || p.id === 'pl_centre') && draft.places.some((q) => q.id === p.id));
  let lost = has.length !== 1 ? null : has[0]!.id === 'pl_station' ? 'pl_centre' : 'pl_station';
  const drafted = draft.places.map((q) => {
    if (saved.places.some((p) => p.id === q.id)) return q;
    const name = saved.places.find((p) => p.id === lost)?.name ?? (lost === 'pl_station' ? 'Station' : 'Centre');
    const back = lost !== null && kindOf(q.points) === lost && q.name.trim().toLowerCase() === name.toLowerCase(), pin = out.findIndex((p) => spots(p) === spots(q));
    const at = pin < 0 && back ? out.findIndex((p) => p.id === lost) : pin;
    const was = at < 0 ? null : out.splice(at, 1)[0]!, id = was ? was.id : back ? lost! : q.id;
    if (back || id === lost) lost = null;
    return { ...q, id, added: was ? was.added : back && id === 'pl_station' ? has[0]!.added - 1 : q.added };
  });
  const a = sideOf(saved.places), b = sideOf(drafted);
  // The judges' side: what is saved, as the judges last read it. It differs from the saved side only by a move no run has
  // read yet, whose homes are judged again once already: a Save judges again only those it adds.
  const j = saved.places.some((p) => p.was) ? sideOf(saved.places, true) : a;
  const pending = j.same !== a.same;
  // How many limits each home is past, on the saved side. Kept.
  const tag = a.limits.map((l) => l.tag).sort().join(';');
  let outA = sides.get(tag);
  if (!outA) {
    outA = new Uint8Array(n);
    for (const l of a.limits) { const o = outBy(l.set, l.limit); for (let i = 0; i < n; i++) outA[i]! += o[i]!; }
    sides.set(tag, outA);
  }
  // The draft's: the saved's, less the limits only it has, with those only the draft has.
  const only = a.limits.slice(), added: typeof a.limits = [];
  for (const l of b.limits) {
    const at = only.findIndex((x) => x.tag === l.tag);
    if (at >= 0) only.splice(at, 1); else added.push(l);
  }
  let outB = outA;
  if (only.length || added.length) {
    outB = outA.slice();
    for (const l of only) { const o = outBy(l.set, l.limit); for (let i = 0; i < n; i++) outB[i]! -= o[i]!; }
    for (const l of added) { const o = outBy(l.set, l.limit); for (let i = 0; i < n; i++) outB[i]! += o[i]!; }
  }
  const askA = askedBy(saved.search), askB = askedBy(draft.search);
  const alike = j.same === b.same;
  // A hunt with no place is judged by no run: nobody is judged again, nor judged at all.
  const judging = draft.places.length > 0;
  const c: Counts = { total: 0, noLocation: 0, leave: [], leaveOpportunities: 0, comeIn: [], comeInOpportunities: 0, toJudge: 0,
    judgedAgain: [], judgedAgainOpportunities: 0, moves: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const f = bits[i]!, before = askA[i] === 1 && outA[i] === 0, after = askB[i] === 1 && outB[i] === 0;
    if (after) { c.total++; if (!(f & 1)) c.noLocation++; }
    c.moves[i] = before ? (after ? 1 : 2) : after ? 3 : 0;
    if (before && !after) {
      c.leave.push(homes[i]![0]);
      if (f & 4) c.leaveOpportunities++;
    } else if (after && !before) {
      c.comeIn.push(homes[i]![0]);
      if (f & 4) c.comeInOpportunities++;
      if (f & 16 && judging) c.toJudge++;
    }
    if (judging && !alike && after && (f & 8) !== 0 && apart(j, b, i) && !(pending && before && apart(j, a, i))) {
      c.judgedAgain.push(homes[i]![0]);
      if (f & 4) c.judgedAgainOpportunities++;
    }
  }
  return c;
}
