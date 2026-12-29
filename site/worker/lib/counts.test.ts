// What a change of The search does, counted: who leaves it and who comes in, by its postcodes, type, price and bedrooms as
// by its places' limits, and who is judged again. One function, which the page embeds by its source. School is made up;
// Station and Centre are the tests' own hunt's (tests/fixtures/places.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsFor as count, nothingJudged, type Asked, type Memo, type SearchHome } from './counts.ts';
import { outside } from '../inside.ts';
import { PAIR, CENTRE, FIXTURE, fromWire, SCHOOL, STATION, STATION4 } from './places-fixture.ts';
import { centreSpots, kmTo, OLDER_NAMES, pastLimit, publicPoint, type Place } from './places.ts';
import { lean } from '../map/place-client.ts';

/** The search every home below is asked for by, unless a test says otherwise. */
const ASKED: Asked = { types: ['house', 'apartment'], postcodes: ['2800', '2801'], price_min: 175_000, price_max: 410_000, bedrooms_min: 1 };
/** Two lists of places under that one search. */
const countsFor = (homes: SearchHome[], a: Place[], b: Place[], memo?: Memo) => count(homes, { search: ASKED, places: a }, { search: ASKED, places: b }, memo);

/** A home as the kept list holds it: its pin, and by default a maybe in the search. `dear`: above the search's price. */
const H = (id: string, at: { lat: number; lon: number } | null, o: { dear?: true; stage?: number; tier?: number; rideNo?: number; pc?: string | null; price?: number | null; beds?: number | null; type?: string | null } = {}) =>
  [id, at?.lat ?? null, at?.lon ?? null, o.price !== undefined ? o.price : o.dear ? 900_000 : 350_000, o.pc !== undefined ? o.pc : '2800', o.beds !== undefined ? o.beds : 2,
    o.type !== undefined ? o.type : 'apartment', o.stage ?? 2, o.tier ?? 2, o.rideNo ?? 0] as SearchHome;
const UNJUDGED = { stage: 0, tier: 0 } as const;
const RIDE_NO = { stage: 1, tier: 1, rideNo: 1 } as const;

/** A point `km` north of School, 210 m east of its meridian (so no test writes School's own coordinates). */
const fromSchool = (km: number) => {
  const [s] = SCHOOL.points;
  const dx = 0.003 * 111.19492664455873 * Math.cos((s!.lat * Math.PI) / 180);
  return { lat: s!.lat + Math.sqrt(km * km - dx * dx) / 111.19492664455873, lon: s!.lon + 0.003 };
};
const school = (limitKm: number | null): Place => ({ ...SCHOOL, limitKm });

/** The hunt's homes, in Mechelen and Antwerp: each kind the rules tell apart. */
const HOMES: SearchHome[] = [
  H('p_mechelen', { lat: 51.019, lon: 4.478 }, { stage: 3, tier: 3 }),                   // by Mechelen's station, an opportunity
  H('p_central', { lat: 51.218, lon: 4.424 }),                                           // by Antwerp-Central
  H('p_vilva', { lat: 50.926, lon: 4.436 }),                                             // by Vilvoorde, which a shape adds
  H('p_vilvb', { lat: 50.9255, lon: 4.4345 }, UNJUDGED),                                 // there too, not judged yet
  H('p_north', { lat: 51.044, lon: 4.469 }),                                             // 3,1 km out, by the pinned point a shape adds
  H('p_east', { lat: 51.0175, lon: 4.5936 }, RIDE_NO),                                   // about 7,7 km east of Mechelen's station
  H('p_ride', { lat: 51.0175, lon: 4.5494 }, RIDE_NO),                                   // about 4,6 km out, a No of an older ride limit
  H('p_above', { lat: 51.028, lon: 4.481 }, { dear: true }),                                 // above the search's price
  H('p_nopin', null, { stage: 2, tier: 2 }),                                             // no pin of its own
];

/** Who the run judges again, worked out apart from countsFor: in the draft's search (a home with no pin always is), with a
 *  verdict a judge gave, and its input changed (`changed`). */
const expected = (homes: SearchHome[], draft: Place[], changed: (h: SearchHome) => boolean) => homes.filter((h) => {
  const [, lat, lon, price, , , , stage, , rideNo] = h;
  if (price! > ASKED.price_max! || stage === 0 || rideNo === 1) return false;
  return (lat === null || lon === null || draft.every((p) => !pastLimit(kmTo(p, lat, lon).km, p.limitKm))) && changed(h);
}).map((h) => h[0]);

test('a tighter limit: who leaves, and the opportunities among them', () => {
  const homes = [H('p_1', fromSchool(1)), H('p_2', fromSchool(1.5)), H('p_3', fromSchool(2.5), { stage: 3, tier: 3 }), H('p_4', fromSchool(2.8))];
  const c = countsFor(homes, [school(3)], [school(2)]);
  assert.deepEqual(c.leave, ['p_3', 'p_4']);
  assert.equal(c.leaveOpportunities, 1);
  assert.deepEqual([...c.moves], [1, 1, 2, 2], 'each home, for the map: two stay, two leave');
  assert.deepEqual([c.comeIn, c.judgedAgain, c.total], [[], [], 2], 'a tighter limit judges nobody again');
});

test('a looser limit: who comes in, and who has no judge yet', () => {
  const homes = [H('p_in', fromSchool(1)), H('p_ride', fromSchool(3.5), RIDE_NO), H('p_new', fromSchool(4.2), UNJUDGED), H('p_old', fromSchool(5.5))];
  const five = countsFor(homes, [school(3)], [school(5)]);
  assert.deepEqual([five.comeIn, five.toJudge], [['p_ride', 'p_new'], 2], 'the ride rule\'s No is no judge\'s');
  const six = countsFor(homes, [school(3)], [school(6)]);
  assert.deepEqual([six.comeIn, six.toJudge], [['p_ride', 'p_new', 'p_old'], 2], 'a verdict a judge gave comes back with its home');
  assert.deepEqual(six.judgedAgain, [], 'nor is it judged again: its input is the same');
});

test('a home with no location is never left out, and counted apart', () => {
  const homes = [H('p_near', fromSchool(1)), H('p_far', fromSchool(2.5)), H('p_none', null)];
  const c = countsFor(homes, [school(null)], [school(2)]);
  assert.deepEqual([c.total, c.noLocation, c.leave], [2, 1, ['p_far']], 'one total, those without a location in it');
  const out = countsFor([...homes, H('p_dear', fromSchool(1), { dear: true }), H('p_dearnone', null, { dear: true })], [school(null)], [school(2)]);
  assert.deepEqual([out.total, out.noLocation], [2, 1], 'never a home above the search\'s price');
});

test('every shape of the fixture judges again what its inputs say', () => {
  // The input names each place, its km and, of several locations, the nearest: a home is read again when one of its nearest is another than before.
  const nearest = (places: Place[], h: SearchHome) => places.map((p) => { const { lat, lon } = kmTo(p, h[1]!, h[2]!).nearest; return `${p.id} ${lat},${lon}`; }).sort().join('; ');
  const again: Record<string, string[]> = {};
  for (const shape of FIXTURE.shapes.filter((c) => c.inputs !== 'pinned')) {
    const draft = shape.places.map(fromWire);
    const got = countsFor(HOMES, PAIR, draft).judgedAgain;
    const changed = (h: SearchHome) => shape.inputs === 'all' || shape.inputs === 'nearest' && h[1] !== null && nearest(PAIR, h) !== nearest(draft, h);
    assert.deepEqual(got, expected(HOMES, draft, changed), shape.name);
    if (shape.inputs === 'all') assert.ok(got.includes('p_nopin'), `${shape.name}: a home with no pin too, its input holds the places`);
    again[shape.name] = got;
  }
  // Said once by name, so that no shape says "nobody" for want of a home it could move.
  assert.deepEqual(again['a fourth public station'], ['p_vilva'], 'only the home nearest the added station, of those a judge read');
  assert.deepEqual(again['a pinned point in Station'], ['p_north']);
  assert.deepEqual(again['Bruges\' centre in Mechelen\'s place'], ['p_mechelen', 'p_north']);
});

test('removing a location only changes the input for homes with a nearest location', () => {
  const one = FIXTURE.shapes.filter((c) => c.inputs === 'pinned');
  assert.deepEqual(one.map((c) => c.name), ['one centre taken out']);
  const single = one[0]!.places.map(fromWire);
  assert.deepEqual(countsFor(HOMES, PAIR, single).judgedAgain, ['p_mechelen', 'p_central', 'p_north']);
  const noPin = [H('p_nopin', null, { stage: 3, tier: 3 })];
  const back = countsFor(noPin, single, PAIR);
  assert.deepEqual([back.judgedAgain, back.judgedAgainOpportunities], [[], 0]);
});

test('in the places shape, a rename, a nearer location and a km judge again; a reorder and a limit don\'t', () => {
  const homes = [H('p_1', fromSchool(1)), H('p_2', fromSchool(2)), H('p_3', { lat: 51.218, lon: 4.424 }), H('p_none', null)];
  const saved = [school(3), { ...STATION4, limitKm: null }];
  assert.deepEqual(countsFor(homes, saved, [saved[1]!, saved[0]!]).judgedAgain, [], 'a reorder: the judges read the order added');
  assert.deepEqual(countsFor(homes, saved, [school(2.5), saved[1]!]).judgedAgain, [], 'a limit');
  assert.deepEqual(countsFor(homes, saved, [{ ...school(3), name: 'Skool' }, saved[1]!]).judgedAgain, ['p_1', 'p_2', 'p_none'],
    'a rename: every home in the search, with a pin or none, as the input holds the name');
  const fewer = { ...saved[1]!, points: saved[1]!.points.filter((p) => p.name !== 'Antwerp-Central') };
  assert.deepEqual(countsFor(homes, [school(null), saved[1]!], [school(null), fewer]).judgedAgain, ['p_3'], 'its nearest station taken out: no pin, no km to change');
});

test('a move no run has read yet: the judges still read the place where it was', () => {
  // School saved 1,1 km north of where it was (`was`, the points the judges last read), before a run has read the move.
  const [s] = SCHOOL.points;
  const homes = Array.from({ length: 40 }, (_, i) => H(`p_${i}`, { lat: s!.lat + (i - 20) * 0.002, lon: s!.lon + 0.004 }));
  const original = school(3);
  const moved: Place = { ...original, points: [{ ...s!, lat: s!.lat + 0.01 }], was: original.points, movedIn: 2 };
  const back = countsFor(homes, [moved], [original]);
  assert.deepEqual(back.judgedAgain, [], 'putting it back judges nobody: the judges read it there');
  const edge = countsFor(homes, [{ ...moved, was: undefined }], [original]);
  assert.deepEqual([back.leave, back.comeIn], [edge.leave, edge.comeIn], 'while the search\'s edge moves back with it');
  assert.ok(back.leave.length > 0 && back.comeIn.length > 0);
  assert.deepEqual(countsFor(homes, [moved], [moved]).judgedAgain, [], 'saving the move again adds nobody: its homes are judged again once');
  assert.deepEqual(countsFor(homes, [moved], [{ ...moved, limitKm: 2 }]).judgedAgain, [], 'nor does a limit');
  // Moved on: judged again, the homes this changes from what the judges read that the first move had not already.
  const further: Place = { ...original, points: [{ ...s!, lat: s!.lat + 0.02 }] };
  const first = countsFor(homes, [original], [moved]).judgedAgain;
  const both = countsFor(homes, [original], [further]).judgedAgain;
  const more = both.filter((id) => !first.includes(id));
  assert.ok(more.length > 0);
  assert.deepEqual(countsFor(homes, [moved], [further]).judgedAgain, more);
});

test('a km that moves by 0,1 alone judges nobody again, as the run has it (house/judge.py KM_APART)', () => {
  const [s] = SCHOOL.points, east = (km: number) => ({ ...s!, lon: s!.lon + km / 70.2 });
  const at = (km: number) => kmTo({ ...SCHOOL, points: [east(km)] }, s!.lat, s!.lon).km!.toFixed(1);
  const home = [H('p_1', { lat: s!.lat, lon: s!.lon })];
  const from = (a: number, b: number, name = SCHOOL.name) =>
    countsFor(home, [{ ...school(null), points: [east(a)] }], [{ ...school(null), name, points: [east(b)] }]).judgedAgain;
  assert.deepEqual([at(1), at(1.1), at(1.2), at(1.3)], ['1.0', '1.1', '1.2', '1.3']);
  assert.deepEqual(from(1, 1.1), [], '1,0 to 1,1 km');
  assert.deepEqual(from(1.1, 1), [], 'and back');
  assert.deepEqual(from(1, 1.2), ['p_1'], '0,2 further is another distance');
  assert.deepEqual(from(1, 1.1, 'Skool'), ['p_1'], 'and 0,1 with another name is judged again for the name');
  // A move saved before that no run has read, by 0,1: it put nobody in line, so moving on by 0,1 more judges them again now.
  const moved: Place = { ...school(null), points: [east(1.1)], was: [east(1)], movedIn: 2 };
  assert.deepEqual(countsFor(home, [moved], [{ ...school(null), points: [east(1.2)] }]).judgedAgain, ['p_1']);
});

test('with no place, nobody is judged: the runs skip the hunt', () => {
  const c = countsFor(HOMES, PAIR, []);
  assert.deepEqual([c.judgedAgain, c.toJudge], [[], 0]);
  assert.deepEqual(c.comeIn, ['p_vilva', 'p_vilvb', 'p_east'], 'its lists hold every home again: no limit leaves one out');
});

test('a home with no verdict is never judged again', () => {
  const homes = [H('p_judged', fromSchool(1)), H('p_new', fromSchool(1.2), UNJUDGED), H('p_none', null)];
  const moved = { ...school(3), points: [{ ...SCHOOL.points[0]!, lat: SCHOOL.points[0]!.lat + 0.01 }] };
  assert.deepEqual(countsFor(homes, [school(3)], [moved]).judgedAgain, ['p_judged']);
});

test('one memo measures each set of points once', () => {
  const memo: Memo = new Map();
  for (let km = 1; km <= 9; km++) countsFor(HOMES, PAIR, [{ ...STATION, limitKm: km }, CENTRE], memo);
  assert.equal(memo.size, 2);
  assert.deepEqual(countsFor(HOMES, PAIR, [{ ...STATION, limitKm: 4 }, CENTRE], memo), countsFor(HOMES, PAIR, [{ ...STATION, limitKm: 4 }, CENTRE]),
    'and counts alike with it');
});

test('countsFor runs alike from its own source', () => {
  const ADDED = FIXTURE.shapes.find((c) => c.name === 'a fourth public station');
  const again = new Function(`return (${lean(String(count))})`)() as typeof count;
  const on = (places: Place[]) => ({ search: ASKED, places });
  assert.deepEqual(again(HOMES, on([SCHOOL, STATION4]), on([{ ...SCHOOL, limitKm: 2 }, STATION4])), countsFor(HOMES, [SCHOOL, STATION4], [{ ...SCHOOL, limitKm: 2 }, STATION4]));
  assert.deepEqual(again(HOMES, on(PAIR), on(ADDED!.places.map(fromWire))), countsFor(HOMES, PAIR, ADDED!.places.map(fromWire)));
});

test('the search\'s own part moves homes too: a price, a postcode, the bedrooms, the type, and what a home does not say', () => {
  const homes = [H('p_in', fromSchool(1)), H('p_dear', fromSchool(1), { price: 430_000, ...UNJUDGED }), H('p_dear2', fromSchool(1), { price: 440_000, stage: 3, tier: 3 }),
    H('p_east', fromSchool(1), { pc: '2801' }), H('p_house', fromSchool(1), { type: 'house' }), H('p_studio', fromSchool(1), { beds: 0 }), H('p_mute', null, { price: null, pc: null, beds: null, type: null })];
  const side = (o: Partial<Asked>) => ({ search: { ...ASKED, ...o }, places: [school(null)] });
  const dearer = count(homes, side({}), side({ price_max: 450_000 }));
  assert.deepEqual([dearer.comeIn, dearer.comeInOpportunities, dearer.toJudge, dearer.judgedAgain, dearer.total], [['p_dear', 'p_dear2'], 1, 1, [], 6]);
  assert.deepEqual(count(homes, side({}), side({ postcodes: ['2800'] })).leave, ['p_east']);
  assert.deepEqual(count(homes, side({}), side({ types: ['house'] })).leave, ['p_in', 'p_east'], 'the apartments; the studio was out, and a home that says no type stays');
  assert.deepEqual(count(homes, side({}), side({ bedrooms_min: null })).comeIn, ['p_studio']);
  // Both at once, as one Save: a home leaves once, whichever part leaves it out.
  const both = count(homes, { search: ASKED, places: [school(3)] }, { search: { ...ASKED, postcodes: ['2800'] }, places: [school(0.5)] });
  assert.deepEqual([both.leave, both.total, both.noLocation], [['p_in', 'p_east', 'p_house'], 1, 1]);
  assert.deepEqual(count(homes, { search: null, places: [] }, { search: null, places: [] }).total, homes.length, 'a hunt that set no search asks nothing');
});

test('a home is in the search exactly when inside.ts says so', () => {
  const values = { price: [null, 0, 174_999, 175_000, 410_000, 410_001], pc: [null, '2800', '2018'], beds: [null, 0, 1, 3], type: [null, '', 'house', 'apartment', 'land'] };
  const homes: SearchHome[] = values.price.flatMap((price) => values.pc.flatMap((pc) => values.beds.flatMap((beds) => values.type.map((type) => H('p', null, { price, pc, beds, type })))));
  for (const search of [ASKED, { ...ASKED, types: ['house'] }, { ...ASKED, types: [] }, { ...ASKED, price_min: null, bedrooms_min: null }, { ...ASKED, price_max: null }]) {
    const { moves } = count(homes, { search, places: [] }, { search, places: [] });
    homes.forEach((h, i) => assert.equal(moves[i] === 1, outside({ price: h[3], postcode: h[4], bedrooms: h[5], type: h[6], lat: null, lon: null }, { version: 1, scope: search }, []) === null, JSON.stringify([h, search])));
  }
});

test('nothing judged yet: no home has a verdict', () => {
  assert.equal(nothingJudged([H('p_1', null, UNJUDGED)]), true);
  assert.equal(nothingJudged(HOMES), false);
});

test('every home of the fixture is in or out of the search as the run sees it', () => {
  const homes = FIXTURE.homes.filter((h) => h.place === 'SCHOOL').map((h, i) => H(`p_${i}`, h.lat === null ? null : { lat: h.lat, lon: h.lon! }));
  const c = countsFor(homes, [], [SCHOOL]);
  assert.deepEqual(c.leave, FIXTURE.homes.filter((h) => h.place === 'SCHOOL').flatMap((h, i) => (h.past ? [`p_${i}`] : [])));
  assert.deepEqual(c.leave.length, 2, '3,06 and 3,10 km: past 3 km; 3,04 is not');
});

test('adding Bruges\' centre judges again only the homes nearest it, and Bruges\' and Ostend\'s stations only those nearest them', () => {
  const homes = [...HOMES, H('p_bruges', { lat: 51.202, lon: 3.233 })];
  const pub = (key: string) => { const p = publicPoint(key)!; return { name: p.name, lat: p.lat, lon: p.lon, from: p.from, key: p.key }; };
  const [station, centre] = PAIR as [Place, Place];
  const centres = { ...centre, points: [...centre.points, pub('bruges-centre')] };
  const free = { ...station, limitKm: null };
  assert.deepEqual(countsFor(homes, [free, centre], [free, centres]).judgedAgain, ['p_bruges'], 'read as by Antwerp before, by Bruges now');
  const both = [{ ...station, points: [...station.points, pub('bruges'), pub('ostend')] }, centres];
  const c = countsFor(homes, PAIR, both);
  assert.deepEqual([c.judgedAgain, c.leave], [['p_bruges'], []], 'past Station\'s limit before, it comes in, and its km are new: no other home\'s are');
  assert.deepEqual(c.comeIn, ['p_bruges']);
});

test('the count\'s own centres and names are the site\'s', () => {
  const src = String(count);
  for (const spot of centreSpots()) assert.ok(src.includes(`'${spot}'`), spot);
  for (const name of Object.values(OLDER_NAMES)) assert.ok(src.includes(`'${name}'`), name);
});

test('a place taken out and added again at its locations in one Save is the place it was', () => {
  const before = PAIR.map((p, i): Place => ({ ...p, id: ['pl_station', 'pl_centre'][i]! })) as [Place, Place], pair = PAIR as [Place, Place];
  const anew = (p: Place, name = p.name): Place => ({ ...p, id: 'new:1', name, added: 3, points: [...p.points].reverse() });
  assert.deepEqual(countsFor(HOMES, before, [before[0], anew(before[1], 'Town')]).judgedAgain, [], 'the judges of a hunt from before places read no name');
  assert.deepEqual(countsFor(HOMES, pair, [pair[0], anew(pair[1])]).judgedAgain, []);
  const renamed = countsFor(HOMES, pair, [pair[0], { ...pair[1], name: 'Town' }]).judgedAgain;
  assert.ok(renamed.length > 0);
  assert.deepEqual(countsFor(HOMES, pair, [pair[0], anew(pair[1], 'Town')]).judgedAgain, renamed, 'a new name is a rename');
});

test('of a hunt from before places, the one of its two places that is missing comes back as itself: in the same Save or a later one', () => {
  const before = PAIR.map((p, i): Place => ({ ...p, id: ['pl_station', 'pl_centre'][i]! })) as [Place, Place];
  const anew = (p: Place): Place => ({ ...p, id: 'new:1', added: 3 });
  const one = [before[0], { ...anew(before[1]), points: before[1].points.slice(0, 1) }];
  assert.deepEqual(countsFor(HOMES, before, one).judgedAgain, expected(HOMES, one, (h) => h[1] !== null && kmTo(one[1]!, h[1]!, h[2]!).nearest.name !== kmTo(before[1], h[1]!, h[2]!).nearest.name), 'one city fewer: who had it nearest');
  const trains = [anew(before[0]), before[1]], fewer = [{ ...trains[0]!, points: before[0].points.slice(1) }, before[1]];
  assert.deepEqual(countsFor(HOMES, before, trains).judgedAgain, [], 'Station the same way, and before Centre in turn');
  assert.deepEqual(countsFor(HOMES, before, fewer).judgedAgain, expected(HOMES, fewer, (h) => h[1] !== null && kmTo(fewer[0]!, h[1]!, h[2]!).nearest.name !== kmTo(before[0], h[1]!, h[2]!).nearest.name));
  // Under another name it is another place, which the judges are to read.
  const station = before[0].points.slice(0, 1), town = before[1].points.slice(0, 1);
  for (const [saved, draft] of [[before, [before[0], { ...anew(before[1]), name: 'Work', points: town }]], [[before[0]], [before[0], { ...anew(before[1]), name: 'Work', points: town }]],
    [before, [{ ...anew(before[0]), name: 'Mum', points: station }, before[1]]], [[before[1]], [{ ...anew(before[0]), name: 'Mum', points: station }, before[1]]]] as const) {
    assert.deepEqual(countsFor(HOMES, [...saved], [...draft]).judgedAgain, expected(HOMES, [...draft], () => true), draft.map((p) => p.name).join());
  }
  const back = [before[0], anew(before[1])];
  assert.deepEqual(countsFor(HOMES, [before[0]], back).judgedAgain, countsFor(HOMES, [before[0]], before).judgedAgain, 'back in a later Save: as the pair itself');
  // What is no such place, or beside neither of the two, is new.
  for (const [saved, draft] of [[before, [before[0], { ...school(3), id: 'new:1', added: 3 }]], [before, [{ ...before[0], id: 'new:1', added: 3 }, { ...before[1], id: 'new:2', added: 4, points: before[1].points.slice(0, 1) }]]] as const) {
    assert.deepEqual(countsFor(HOMES, [...saved], [...draft]).judgedAgain, expected(HOMES, [...draft], () => true), 'every home, and the page says so before the Save');
  }
});
