// What The search says and draws of itself (map/search-kit.ts): the draft as changes, laid on another version; the bar's
// words; where a home can be; and its three screens. School is made up; Station and Centre are the tests' own
// hunt's (tests/fixtures/places.json).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsFor, type SearchHome } from '../lib/counts.ts';
import { PAIR, CENTRE, SCHOOL, STATION, STATION4 } from '../lib/places-fixture.ts';
import { CITIES, cityAround, outlineOf, searchable, spotWords, townOf, type Place } from '../lib/places.ts';
import { EDITOR } from './editor.ts';
import { lean } from './place-client.ts';
import { searchKit, type Draft, type Known, type KitIn } from './search-kit.ts';

const IN: KitIn = { town: (pc) => townOf(pc) ?? '', city: cityAround, ring: outlineOf, spot: spotWords, searched: searchable };
const K = searchKit(IN);
const NOW = Date.UTC(2026, 11, 23, 19);
const known = (o: Partial<Known> = {}): Known => ({ owner: true, setter: 'Lena', tag: '', hidden: '', quiet: false, spare: 120, waiting: 0, reading: {}, unsaid: [], most: 60, mostPlaces: 8, mostPoints: 8, ...o });
const ANTWERP = ['2000', '2018'], MECHELEN = ['2800', '2801', '2811'], BRUGES = ['8000', '8200', '8380'];
const saved = (o: Partial<Draft> = {}): Draft => ({ types: ['house', 'apartment'], postcodes: [...ANTWERP, ...MECHELEN, ...BRUGES], price_min: 175000, price_max: 410000, bedrooms_min: 1, places: PAIR, ...o });
const MOST = { codes: 60, places: 8, points: 8 };
const to = (was: Draft, edit: (d: Draft) => void): Draft => { const d = K.copy(was); edit(d); return d; };
const station = (d: Draft) => d.places[0]!;
const work = (points: Place['points'] = SCHOOL.points): Place => ({ id: 'new:1', name: 'Work', limitKm: null, added: 3, points });
/** `n` homes with a judge's verdict, `k` km east of Mechelen's station, the first `opps` of them opportunities. */
const homes = (n: number, k: number, opps = 0, pc = '2800'): SearchHome[] => Array.from({ length: n }, (_, i) => [`${k}-${i}`, 51.0175, 4.4836 + k / 69.95, 300000, pc, 2, 'house', 3, i < opps ? 3 : 2, 0]);
const count = (list: SearchHome[], a: Draft, b: Draft) => countsFor(list, { search: a, places: a.places }, { search: b, places: K.counted(b) });
const said = (html: string) => html.replace(/<span aria-hidden="true">[\s\S]*?<\/span>/g, '').replace(/<[^>]*>/g, '');
const shown = (html: string) => html.replace(/<span class="vh">[\s\S]*?<\/span>/g, '').replace(/<[^>]*>/g, '');

test('a draft is its changes, and laid on what it was made from it is itself again', () => {
  const was = saved(), now = to(was, (d) => { station(d).limitKm = 4; d.postcodes = d.postcodes.filter((pc) => pc !== '8000').concat('8340').sort(); d.price_max = 450000; d.places.push(work()); d.places.unshift(d.places.splice(1, 1)[0]!); });
  const c = K.change(was, now);
  assert.deepEqual([c.add, c.del, c.fields, c.gone, c.set, c.fresh.map((p) => p.id), c.first], [['8340'], ['8000'], { price_max: 450000 }, [], { pl_ourtrain: { limitKm: 4 } }, ['new:1'], 'pl_ourtowns']);
  assert.deepEqual(K.onto(was, c, MOST), { draft: now, lost: 0 });
  assert.ok(K.none(K.change(was, K.copy(was))) && !K.none(c));
  assert.ok(K.none(K.change(was, to(was, (d) => { station(d).points.reverse(); }))), 'the same points in another order are no change');
});

test('laid on a search saved meanwhile, a draft keeps what that Save changed and its own changes on top', () => {
  const was = saved(), mine = K.change(was, to(was, (d) => { station(d).limitKm = 4; d.postcodes = d.postcodes.filter((pc) => pc !== '8000'); }));
  const other = to(was, (d) => { station(d).name = 'Trains'; station(d).limitKm = 8; d.postcodes = ['2000', '2800', '8000']; d.bedrooms_min = 3; });
  const { draft, lost } = K.onto(other, mine, MOST);
  assert.deepEqual([draft.postcodes, draft.bedrooms_min, station(draft).name, station(draft).limitKm, lost], [['2000', '2800'], 3, 'Trains', 4, 0]);
  // A place removed there stays removed, and what of the draft was about it goes, and is counted.
  const without = K.onto(to(was, (d) => { d.places.shift(); }), mine, MOST);
  assert.deepEqual([without.draft.places.map((p) => p.id), without.lost], [['pl_ourtowns'], 1]);
  // No room left: a 61st postcode and a 9th place are left out, and counted.
  const full = to(was, (d) => { d.places = Array.from({ length: 8 }, (_, i) => ({ ...CENTRE, id: `pl_${'abcdefgh'[i]}xxxxx`, name: `P${i}` })); });
  assert.equal(K.onto(full, K.change(was, to(was, (d) => { d.places.push(work()); })), MOST).lost, 1);
  assert.equal(K.onto(was, K.change(was, to(was, (d) => { d.postcodes.push('8340'); })), { codes: 8, places: 8 }).lost, 1);
});

test('the bar says each change, from three on how many, and what they do', () => {
  const was = saved(), list = [...homes(40, 1), ...homes(149, 4.5, 14)], k = known();
  const bar = (edit: (d: Draft) => void, screen = 'rest', o: Partial<Known> = {}) => { const now = to(was, edit); return K.bar(was, now, count(list, was, now), { ...k, ...o }, NOW, screen); };
  assert.equal(K.bar(was, K.copy(was), null, k, NOW, 'rest'), null, 'nothing changed, no bar');
  assert.deepEqual(bar((d) => { station(d).limitKm = 4; }), { shown: 'Station: within 4 km. 149 homes leave.', said: 'Station: within 4 km. 149 homes leave.', no: false });
  assert.equal(bar((d) => { station(d).limitKm = 4; }, 'place')!.shown, 'Station: within 4 km.', 'on its own page the slider says the homes');
  assert.equal(bar((d) => { station(d).limitKm = 6.3; })!.shown, 'Station: within 6,3 km.');
  assert.equal(bar((d) => { station(d).limitKm = 6.3; })!.said, 'Station: within 6.3 km.', 'and a screen reader hears it the English way');
  assert.equal(bar((d) => { station(d).limitKm = null; })!.shown, 'Station: any distance.');
  assert.equal(bar((d) => { d.places.push(work()); })!.shown, 'Work is new. The judges will read 189 homes again, done by about 25 Dec.');
  assert.equal(bar((d) => { d.places.push(work()); }, 'rest', { quiet: true })!.shown, 'Work is new.', 'before a first sweep nothing is judged again');
  assert.equal(bar((d) => { d.places.push(work()); }, 'rest', { spare: 0 })!.shown, 'Work is new. The judges will read 189 homes again, after the new homes.', 'new homes take the whole share: no date');
  assert.equal(bar((d) => { d.places.shift(); })!.shown.split('.')[0], 'Station is removed');
  assert.equal(bar((d) => { station(d).name = 'Trains'; })!.shown, 'Station is now Trains. The judges will read 189 homes again, done by about 25 Dec.', 'the judges read the name');
  assert.equal(bar((d) => { d.places.reverse(); })!.shown, 'Lists show the km to Centre.');
  assert.equal(bar((d) => { d.postcodes = d.postcodes.filter((pc) => pc !== '8000'); })!.shown, '8000 Bruges out.');
  assert.equal(bar((d) => { d.postcodes = d.postcodes.filter((pc) => !BRUGES.includes(pc)); })!.shown, '3 postcodes out.');
  assert.equal(bar((d) => { d.postcodes.push('8340'); })!.shown, '8340 Damme in. The next search will find homes there.', 'homes in a postcode just added are not counted as a number');
  assert.equal(bar((d) => { d.price_max = 450000; })!.shown, '€ 175.000 to € 450.000.');
  assert.equal(bar((d) => { d.price_max = 450000; })!.said, '€175,000 to €450,000.');
  assert.equal(bar((d) => { d.types = ['house']; d.bedrooms_min = 2; })!.shown, 'Houses only. 2 bedrooms or more.');
  assert.equal(bar((d) => { station(d).limitKm = 4; d.price_max = 450000; d.postcodes = d.postcodes.filter((pc) => pc !== '8000'); })!.shown, '3 changes. 149 homes leave.');
});

test('a rename that sends homes back to the judges says so', () => {
  const was = saved({ places: [SCHOOL, STATION4] }), now = to(was, (d) => { station(d).name = 'Lycée'; });
  assert.equal(K.bar(was, now, count(homes(200, 0), was, now), known(), NOW, 'place')!.shown, 'School is now Lycée. The judges will read 200 homes again, done by about 25 Dec.');
});

test('a place\'s own page counts what that place does, the other changes taken as made', () => {
  const was = saved(), now = to(was, (d) => { station(d).limitKm = 4; d.postcodes = d.postcodes.slice(1); d.places.push(work()); });
  const base = K.without(was, now, STATION4.id);
  assert.equal(station(base).limitKm, station(was).limitKm);
  assert.deepEqual([base.postcodes, base.places.length], [now.postcodes, now.places.length], 'the rest is as the draft has it');
  assert.equal(K.without(was, now, work().id).places.length, was.places.length, 'a new place is not there yet');
  assert.equal(station(now).limitKm, 4, 'the draft itself is left alone');
});

test('points put in and taken out are laid on what another device left, one by one', () => {
  const was = saved(), [first, second] = station(was).points;
  const mine = K.change(was, to(was, (d) => { station(d).points = station(d).points.slice(1).concat(SCHOOL.points); }));
  const theirs = to(was, (d) => { station(d).points.push({ name: null, lat: 51.02, lon: 4.48 }); station(d).limitKm = 9; });
  const { draft, lost } = K.onto(theirs, mine, MOST);
  assert.equal(lost, 0);
  assert.equal(station(draft).limitKm, 9);
  const at = station(draft).points.map((q) => q.lat);
  assert.deepEqual([at.includes(first!.lat), at.includes(second!.lat), at.includes(51.02), at.includes(SCHOOL.points[0]!.lat)], [false, true, true, true]);
  const full = to(theirs, (d) => { while (station(d).points.length < 8) station(d).points.push({ name: null, lat: 51 + station(d).points.length / 100, lon: 4 }); });
  assert.equal(K.onto(full, K.change(was, to(was, (d) => { station(d).points.push(SCHOOL.points[0]!); })), MOST).lost, 1, 'a ninth is left out, and counted');
});

test('what is changed while a Save is on its way stays, a new place under the id it was given', () => {
  const was = saved(), sent = to(was, (d) => { d.places.push(work()); });
  const kept = to(sent, (d) => { d.places[2]!.id = 'pl_wwwwwwww'; });
  assert.deepEqual(K.landed(sent, K.copy(sent), kept, MOST), { draft: kept, ids: { 'new:1': 'pl_wwwwwwww' }, still: true });
  const since = to(sent, (d) => { d.places[2]!.limitKm = 5; d.places.unshift(d.places.splice(2, 1)[0]!); d.price_max = 1; });
  const r = K.landed(sent, since, kept, MOST);
  assert.deepEqual([r.still, r.draft.price_max, r.draft.places.map((p) => [p.id, p.limitKm])], [false, 1, [['pl_wwwwwwww', 5], ['pl_ourtrain', 5], ['pl_ourtowns', null]]]);
  assert.deepEqual(K.landed(sent, to(sent, (d) => { d.places.pop(); }), kept, MOST).draft.places.length, 2, 'removed meanwhile');
});

test('a search with nowhere yet is told where to begin, and one city taken out and ticked again is whole', () => {
  const empty = saved({ postcodes: [], places: [] });
  assert.equal(K.bar(empty, to(empty, (d) => { d.price_max = 1e6; }), null, known(), NOW, 'rest')!.shown, 'Choose where to look first, under Where.');
  const was = saved(), out = to(was, (d) => { d.postcodes = d.postcodes.filter((pc) => !BRUGES.includes(pc)); });
  const bruges = K.cities(out, was).find((c) => c.key === 'bruges')!;
  assert.deepEqual([bruges.all, bruges.on], [BRUGES, []]);
  assert.match(K.where(was, out, known(), []), />None of 3<span/);
  assert.deepEqual(K.change(was, to(out, (d) => { d.postcodes = d.postcodes.concat(bruges.all).sort(); })).add, []);
});

test('a new place keeps its name first, a saved one has it after its points', () => {
  const was = saved(), order = (p: ReturnType<typeof work>) => { const h = K.place(was, was, p, null, known(), false); return [h.indexOf('id="nm"') < h.indexOf('<h2>'), h.includes('id="lim"')]; };
  assert.deepEqual([order(work([])), order(work()), order(station(was) as never)], [[true, false], [true, true], [false, true]]);
});

test('what can\'t be saved says why, and holds Save', () => {
  const was = saved(), k = known();
  const why = (edit: (d: Draft) => void) => { const b = K.bar(was, to(was, edit), null, k, NOW, 'rest')!; assert.equal(b.no, true); return b.shown; };
  assert.equal(why((d) => { d.postcodes = []; }), 'Keep at least one postcode.');
  assert.equal(why((d) => { d.types = []; }), 'Choose at least one type.');
  assert.equal(why((d) => { d.price_min = 410000; }), 'From must be below Up to.');
  assert.equal(K.bar(was, to(was, (d) => { d.places.push({ ...work([]), name: '' }); }), null, k, NOW, 'place'), null, 'a new place given nothing yet is no change');
  assert.match(K.place(was, was, { ...work([]), name: '' }, null, k, false), /id="rm" hidden/, 'nothing given, nothing to remove');
  assert.equal(why((d) => { d.places.push(work([])); }), 'Give Work a point.');
  assert.equal(why((d) => { d.places.push({ ...work(), name: '<b>' }); }), 'Only letters, digits, spaces and & \' . , - may be in a name.');
  assert.equal(why((d) => { d.places.push({ ...work(), name: ' ' }); }), 'Give the place a name.');
  assert.equal(why((d) => { d.places.push({ ...work(), name: 'station' }); }), 'Two places are called station.');
});

test('one total, those without a location in it, at rest and beside every change', () => {
  const was = saved(), list = [...homes(1800 - 300, 1), ...homes(149, 4.5, 14), ...homes(300, 0).map((h): SearchHome => [h[0], null, null, h[3], h[4], h[5], h[6], h[7], h[8], h[9]])];
  assert.equal(shown(K.total(count(list, was, was))), '1.949 homes in the search, 300 of them without a location.');
  assert.equal(said(K.total(count(list, was, was))), '1,949 homes in the search, 300 of them without a location.');
  const tight = count(list, was, to(was, (d) => { station(d).limitKm = 4; }));
  assert.equal(shown(K.effect(tight)), '149 homes leave, 14 of them opportunities. 1.800 stay.');
  assert.equal(said(K.effect(tight)), '149 homes leave, 14 of them opportunities. 1,800 stay.');
  assert.equal(shown(K.effect(count(list, was, was))), '1.949 homes in the search, 300 of them without a location.');
  const one = count(homes(1, 4.5, 1), was, to(was, (d) => { station(d).limitKm = 4; }));
  assert.equal(shown(K.effect(one)), '1 home leaves, 1 of them an opportunity. 0 stay.');
});

test('a postcode wholly past a limit holds no home: said by the place it is too far from', () => {
  const was = saved({ places: [{ ...STATION, points: [...STATION.points, { name: 'Bruges', lat: 51.1972, lon: 3.2167, from: 'station', key: 'bruges' }] }, CENTRE] });
  assert.deepEqual(K.tooFar(was), { codes: ['8380'], from: ['Station'] }, 'Lissewege; Bruges and Sint-Andries are within 5 km of its station');
  assert.match(K.rest(was, was, null, known(), NOW), /<small>1 is too far from Station<\/small>/);
  assert.deepEqual(K.tooFar(saved({ places: [{ ...STATION, limitKm: null }] })), { codes: [], from: [] }, 'no limit leaves none out');
  // The point inside the postcode, or an edge just within reach: a home can be there.
  const at = (limitKm: number): Place => ({ ...SCHOOL, limitKm });
  assert.equal(K.beyond(outlineOf('2800'), at(0.5)), false);
  assert.equal(K.beyond(outlineOf('8000'), at(40)), true);
  assert.equal(K.beyond([], at(0.5)), false, 'no outline, nothing said');
  assert.equal(K.beyond([[51.036, 4.468], [51.036, 4.478], [51.046, 4.478]], at(2.5)), false, '2,4 km to its nearest edge');
  assert.equal(K.beyond([[51.036, 4.468], [51.036, 4.478], [51.046, 4.478]], at(2)), true);
});

test('Where is by city, one tick each, in the site\'s own order however few are left', () => {
  const was = saved();
  const bySite = <T extends unknown[]>(rows: T[]): T[] => CITIES.flatMap((c) => rows.filter((r) => r[0] === c.name));
  assert.deepEqual(K.cities(was, was).map((c) => [c.name, c.on.length]), bySite([['Bruges', 3], ['Antwerp', 2], ['Mechelen', 3]]));
  const now = to(was, (d) => { d.postcodes = [...MECHELEN, '8000']; });
  assert.deepEqual(K.cities(now, was).map((c) => [c.name, c.on.length, c.all.length]), bySite([['Bruges', 1, 3], ['Antwerp', 0, 2], ['Mechelen', 3, 3]]), 'what was taken out stays in the list until it is saved');
  const html = K.where(was, now, known(), ['bruges']);
  assert.match(html, /data-all="antwerp"><span>Around Antwerp<\/span>/, 'none left: not ticked');
  assert.match(html, /data-all="bruges" checked data-some>/, 'some left: neither');
  assert.match(html, /<section class="cg out" data-city="bruges">/);
  assert.match(html, /aria-expanded="true" aria-controls="cg-bruges">1 of 3<span class="vh"> around Bruges<\/span>/);
  const [a, b, c] = bySite([['Bruges'], ['Antwerp'], ['Mechelen']]);
  assert.match(K.rest(was, was, null, known(), NOW), new RegExp(`<span class="n">8 postcodes</span>[\\s\\S]*<small>Around ${a}, ${b} and ${c}</small>`));
});

test('the slider steps by half a kilometre to 10, then wider, and keeps a limit it has no step for', () => {
  assert.deepEqual([K.STEPS[0], K.STEPS[1], K.STEPS[19], ...K.STEPS.slice(20)], [0.5, 1, 10, 12, 15, 20, 30, 50, null]);
  const was = saved({ places: [{ ...STATION, limitKm: 6.3 }, CENTRE] }), html = K.place(was, was, station(was), null, known(), false);
  assert.match(html, /<span id="lw"><span aria-hidden="true">Within 6,3 km<\/span><span class="vh">Within 6\.3 km<\/span><\/span>/);
  assert.match(html, /<input type="range" class="live" id="lim" [^>]*value="12"[^>]*aria-valuetext="Within 6\.3 km">/, 'at the nearest step, 6,5, until it is moved');
  assert.equal(K.stepOf(null), K.STEPS.length - 1);
});

test('a place\'s page: what it was, whose its points are, and a row says what changed and who still reads', () => {
  const was = saved(), now = to(was, (d) => { station(d).limitKm = 4; d.places.push(work()); });
  assert.match(K.place(was, now, station(now), null, known(), false), /<small class="was" id="lwas">was 5 km<\/small>/);
  const mine = K.place(was, now, now.places[2]!, null, known(), false);
  assert.match(mine, /<span>A spot in Mechelen<\/span><span class="vh">, show it on the map<\/span><small>Only you see where it is<\/small>/);
  assert.doesNotMatch(K.place(was, now, station(now), null, known(), false), /Only you see/);
  assert.match(mine, /aria-label="Remove A spot in Mechelen">Remove</);
  const rest = K.rest(was, now, null, known({ reading: { pl_ourtowns: NOW + 86400000, pl_ourtrain: NOW - 1 } }), NOW);
  assert.match(rest, /Station<\/span>[\s\S]*?<small class="was">was 5 km<\/small><\/a>/);
  assert.equal([...rest.matchAll(/Judges reading again, until 24 Dec/g)].length, 1, 'Centre\'s; Station\'s is over');
  assert.match(rest, /<option value="pl_ourtrain" selected>Station<\/option><option value="pl_ourtowns">Centre<\/option>/);
  assert.match(rest, /href="\/search\/place\/new"/);
  assert.match(K.place(was, was, station(was), null, known({ unsaid: ['pl_ourtrain'], tag: '?c=h_x' }), false), /<a class="addl" href="\/guidance\?suggest=pl_ourtrain&amp;c=h_x">Your guidance doesn’t say how much Station matters/);
});

test('someone who may not set the places reads them: no link, no order, nothing of where they are', () => {
  const bare = saved({ places: PAIR.map((p) => ({ ...p, points: [] })) });
  const html = K.rest(bare, bare, null, known({ owner: false, tag: '?c=h_x' }), NOW);
  assert.match(html, /<div class="rw"><span class="n">Station<\/span><span class="vh">, <\/span><span class="w">Within 5 km<\/span><\/div>/);
  assert.match(html, /<a class="addl" href="\/places\?c=h_x">Lena sets these/);
  assert.doesNotMatch(html, /name="first"|\/search\/place\/|No point yet|too far|Add a place/);
});

test('every name a person typed is escaped, on every screen', () => {
  const evil = '<b>"x\'&', was = saved({ places: [{ ...SCHOOL, name: evil, points: [{ ...SCHOOL.points[0]!, name: evil }] }, STATION4] });
  for (const html of [K.rest(was, was, null, known({ setter: evil }), NOW), K.rest(was, was, null, known({ owner: false, setter: evil }), NOW), K.where(was, was, known(), ['mechelen']), K.place(was, was, station(was), null, known({ unsaid: [SCHOOL.id] }), true)]) {
    assert.doesNotMatch(html, /<b>"x/);
    assert.ok(!/="[^"]*<b>/.test(html));
  }
});

test('the kit runs alike from its own source, as the page carries it', () => {
  const again = new Function(`return (${lean(String(searchKit))})`)()(IN) as typeof K;
  const was = saved(), now = to(was, (d) => { station(d).limitKm = 4; d.places.push(work()); }), c = count(homes(20, 4.5), was, now);
  for (const run of [(k: typeof K) => k.rest(was, now, c, known(), NOW), (k: typeof K) => k.where(was, now, known(), []), (k: typeof K) => k.place(was, now, station(now), c, known(), true), (k: typeof K) => JSON.stringify(k.bar(was, now, c, known(), NOW, 'rest'))]) assert.equal(run(again), run(K));
});

test('all the page\'s script asks of the kit is there', () => {
  const asked = [...new Set([...EDITOR.matchAll(/\bK\.([a-zA-Z]+)/g)].map((m) => m[1]!))];
  assert.ok(asked.length > 20);
  assert.deepEqual(asked.filter((name) => !(name in K)), []);
});

test('a price as typed, its cents told from its thousands', () => {
  for (const [typed, euros] of [['450.000', 450000], ['€ 450 000', 450000], ['450.000,00', 450000], ['450,000.00', 450000], ['450000,5', 450000], ['4.000.00', 400000], ['45.00', 4500], ['', null], ['any', null], [null, null]] as const)
    assert.equal(K.euros(typed), euros, String(typed));
});
