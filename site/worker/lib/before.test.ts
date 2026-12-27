// A hunt from before places (lib/places.ts fromBefore): its two places carry the ids they got when they were made of its stations and its cities'
// centres. The judges read it in the older input, and its homes keep the verdicts they have only while that input stays. On a made-up hunt. The same
// questions for any other hunt: lib/places.test.ts, lib/counts.test.ts and map/search-kit.test.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsFor as count, type Asked, type Memo, type SearchHome } from './counts.ts';
import { BEFORE, FIXTURE } from './before-fixture.ts';
import { fromWire } from './places-fixture.ts';
import { byAdded, cityAround, kmTo, outlineOf, pastLimit, searchable, spotWords, fromBefore, townOf, type Place } from './places.ts';
import { searchKit, type Draft, type Known } from '../map/search-kit.ts';

/** The search every home below is asked for by, unless a test says otherwise. */
const ASKED: Asked = { types: ['house', 'apartment'], postcodes: ['2800', '2018'], price_min: 175_000, price_max: 410_000, bedrooms_min: 1 };
/** Two lists of places under that one search. */
const countsFor = (homes: SearchHome[], a: Place[], b: Place[], memo?: Memo) => count(homes, { search: ASKED, places: a }, { search: ASKED, places: b }, memo);

/** A home as the kept list holds it: its pin, and by default a maybe in the search. `dear`: above the search's price. */
const H = (id: string, at: { lat: number; lon: number } | null, o: { dear?: true; stage?: number; tier?: number; rideNo?: number; pc?: string | null; price?: number | null; beds?: number | null; type?: string | null } = {}) =>
  [id, at?.lat ?? null, at?.lon ?? null, o.price !== undefined ? o.price : o.dear ? 900_000 : 350_000, o.pc !== undefined ? o.pc : '2800', o.beds !== undefined ? o.beds : 2,
    o.type !== undefined ? o.type : 'apartment', o.stage ?? 2, o.tier ?? 2, o.rideNo ?? 0] as SearchHome;
const UNJUDGED = { stage: 0, tier: 0 } as const;
const RIDE_NO = { stage: 1, tier: 1, rideNo: 1 } as const;

/** Homes in Mechelen, in Antwerp and between: each kind the rules tell apart. */
const HOMES: SearchHome[] = [
  H('p_mechelen', { lat: 51.0400, lon: 4.4700 }, { stage: 3, tier: 3 }),                 // 2,7 km from Mechelen station, an opportunity
  H('p_central', { lat: 51.2180, lon: 4.4230 }),                                         // by Antwerp-Central
  H('p_vila', { lat: 50.9250, lon: 4.4340 }),                                            // by Vilvoorde's, which a shape adds
  H('p_vilb', { lat: 50.9245, lon: 4.4335 }, UNJUDGED),                                  // there too, not judged yet
  H('p_bruges', { lat: 51.2020, lon: 3.2330 }),                                          // by Bruges' centre, which a shape adds
  H('p_east', { lat: 51.0175, lon: 4.5936 }, RIDE_NO),                                   // 7,7 km east of Mechelen station
  H('p_ride', { lat: 51.0175, lon: 4.5536 }, RIDE_NO),                                   // 4,9 km out, a No of an older ride limit
  H('p_above', { lat: 51.0283, lon: 4.4810 }, { dear: true }),                           // above the search's price
  H('p_nopin', null, { stage: 2, tier: 2 }),                                             // no pin of its own
];
/** Of those, the homes in the draft's search whose nearest station or centre a shape changes, worked out by hand. p_vila and p_bruges are past
 *  Station's 5 km, but for p_vila when Vilvoorde's station is one of its. */
const MOVED: Record<string, string[]> = {
  'a fourth public station': ['p_vila'], "Bruges' centre added to Centre": [], "Bruges' centre in Mechelen's place": ['p_mechelen'], 'one centre taken out': ['p_central'],
};

/** Who the run judges again, worked out apart from countsFor: in the draft's search (a home with no pin always is), with a
 *  verdict a judge gave, and its input changed (`changed`). */
const expected = (homes: SearchHome[], draft: Place[], changed: (h: SearchHome) => boolean) => homes.filter((h) => {
  const [, lat, lon, price, , , , stage, , rideNo] = h;
  if (price! > ASKED.price_max! || stage === 0 || rideNo === 1) return false;
  return (lat === null || lon === null || draft.every((p) => !pastLimit(kmTo(p, lat, lon).km, p.limitKm))) && changed(h);
}).map((h) => h[0]);

test('every shape of the fixture', () => {
  for (const c of FIXTURE.shapes) assert.equal(fromBefore(c.places.map(fromWire)), c.before, c.name);
  assert.ok(fromBefore(BEFORE));
});

/** The fixture's lists that hold a place of BEFORE's under another id, at its very locations. */
const ANEW = ['the same two places under ids by lot', 'Station alone under an id by lot', 'Centre taken out and made again'];

test('every shape of the fixture judges again what its inputs say', () => {
  assert.ok(ANEW.every((name) => FIXTURE.shapes.some((s) => s.name === name)));
  for (const shape of FIXTURE.shapes) {
    const draft = shape.places.map(fromWire);
    const got = countsFor(HOMES, BEFORE, draft).judgedAgain;
    // For the run a list with other ids is another shape; a draft that adds a place where one it leaves out stands is saved under the id that one has.
    if (ANEW.includes(shape.name)) { assert.deepEqual(got, [], shape.name); continue; }
    if (shape.inputs === 'same') assert.deepEqual(got, [], shape.name);
    // Another shape judges every home again, one with no pin of its own too: its input holds the places.
    if (shape.inputs === 'all') assert.deepEqual(got, expected(HOMES, draft, () => true), shape.name);
    if (shape.inputs === 'all') assert.ok(got.includes('p_nopin'), shape.name);
    if (shape.inputs === 'nearest') {
      const want = expected(HOMES, draft, (h) => h[1] !== null && [0, 1].some((i) => kmTo(byAdded(draft)[i]!, h[1]!, h[2]!).nearest.name !== kmTo(byAdded(BEFORE)[i]!, h[1]!, h[2]!).nearest.name));
      assert.deepEqual(got, want, shape.name);
      assert.deepEqual(want, MOVED[shape.name], shape.name);
    }
  }
});

test('a rename of Station judges nobody again: the older input never held the name', () => {
  const K = searchKit({ town: (pc) => townOf(pc) ?? '', city: cityAround, ring: outlineOf, spot: spotWords, searched: searchable });
  const was: Draft = { types: ['house', 'apartment'], postcodes: ['2800'], price_min: null, price_max: 410_000, bedrooms_min: null, places: BEFORE }, now = K.copy(was);
  now.places[0]!.name = 'Trains';
  const known: Known = { owner: true, setter: 'Lena', tag: '', hidden: '', quiet: false, spare: 120, waiting: 0, reading: {}, unsaid: [], most: 60, mostPlaces: 8, mostPoints: 8 };
  const moved = count(HOMES, { search: was, places: was.places }, { search: now, places: K.counted(now) });
  assert.deepEqual(moved.judgedAgain, []);
  assert.equal(K.bar(was, now, moved, known, Date.UTC(2026, 11, 23, 19), 'rest')!.shown, 'Station is now Trains.');
});
