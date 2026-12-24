// What the sun map says beside its drawing (map/sun-sheet.ts): what a dot stands for, the two lines, the rooms and the three moments.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { spokenText } from '../lib/testdb.ts';
import { FX, GARDEN, SIDE, STREET } from '../lib/sun-fixture.ts';
import { K } from '../lib/sun.ts';
import { lambertKit } from './lambert.ts';
import { sheetKit, type Sheet, type SunHome } from './sun-sheet.ts';

const S = sheetKit(K), link = (w: Record<string, string>) => `/m?${new URLSearchParams(w)}`;
/** A skyline in short, one height for every way: sun from any side while it stands above that. */
const flat = (deg: number) => K.pack(K.skyOf(FX.row.sides[GARDEN]!, 1).map(() => deg), 3);
const words = (html: string) => spokenText(html).replace(/\s+/g, ' ').trim();
const sky = (n: number) => K.pack(K.skyOf(FX.row.sides[n]!, 1), 1);
const home = (over: Partial<SunHome> = {}): SunHome => ({ id: 'p_g', name: 'Voorbeeldstraat 12', no: '12', href: '/p/p_g', lat: 51.04, lon: 4.47, x: 0, y: 0, ring: [], known: true, why: '', ask: null,
  rooms: [{ key: 'living', name: 'Living room', sky: sky(GARDEN), walls: [] }, { key: 'bedroom', name: 'Bedroom', sky: sky(STREET), walls: [] }], ...over });
/** A home nobody has given a living room: any side of it, then its three sides. */
const unset = (over: Partial<SunHome> = {}): SunHome => {
  const sides = ([['South-east', GARDEN], ['North-west', STREET], ['North-east', SIDE]] as const).map(([name, n]) => ({ key: name, name, side: true, sky: sky(n), walls: [] }));
  return home({ known: false, rooms: [{ key: 'any', name: 'Any side', sides: [1, 2, 3], walls: [], sky: K.pack(K.lowest([GARDEN, STREET, SIDE].map((n) => K.skyOf(FX.row.sides[n]!, 1))), 1) }, ...sides], ...over });
};
const sheet = (over: Partial<Sheet> = {}): Sheet => ({ home: null, room: 0, day: 172, t: 13.5, seen: null, ...over });

test('the dots’ text: a line a home, a later line stands over an earlier one, and one without a dot takes it away', () => {
  const dots = S.dotsOf(`p_a 82 ${flat(10)}\np_b - ${flat(20)}\np_c 40 ${flat(30)}\nnonsense\n p_x\np_a - ${flat(5)}\np_c - `);
  assert.deepEqual([...dots], [['p_a', [false, flat(5)]], ['p_b', [false, flat(20)]]]);
  assert.equal(S.dotsOf('').size, 0);
});

test('a dot is yellow where the sun shines, filled where its living room is known; at one address the most telling stands', () => {
  const dots = S.dotsOf(`p_in 82 ${flat(10)}\np_out 60 ${flat(50)}\np_side - ${flat(10)}\np_dim - ${flat(50)}`), at = (id: string, alt = 30) => S.state(id, dots, 180, alt);
  assert.deepEqual(['p_in', 'p_out', 'p_side', 'p_dim', 'p_new'].map((id) => at(id)), [2, 1, 4, 3, 0]);
  assert.deepEqual(['p_in', 'p_side'].map((id) => at(id, -1)), [1, 3], 'no sun at night, whatever its skyline');
  const tone = (...ids: string[]) => S.tone(ids, dots, 180, 30);
  assert.deepEqual([tone('p_new', 'p_dim'), tone('p_dim', 'p_out'), tone('p_out', 'p_side'), tone('p_side', 'p_in'), tone('p_new')], [3, 1, 4, 2, 0]);
  const seen = { lit: 0, of: 0, not: 0 };
  S.tone(['p_in', 'p_out', 'p_new'], dots, 180, 30, seen);
  S.tone(['p_side'], dots, 180, 30, seen);
  assert.deepEqual(seen, { lit: 2, of: 3, not: 1 }, 'homes are counted, not addresses');
});

test('its two lines: what is in view, or the home that is picked and what its sun does', () => {
  const says = (o: Partial<Sheet>) => S.says(sheet(o));
  assert.deepEqual(says({ seen: { lit: 1234, of: 2189, not: 347 } }), ['Sun in 1.234 of 2.189 homes', '347 more not known yet']);
  assert.deepEqual(says({ seen: { lit: 0, of: 1, not: 0 } }), ['Sun in 0 of 1 home', 'In view']);
  assert.deepEqual(says({ seen: { lit: 0, of: 0, not: 3 } }), ['3 homes in view', 'Their sun is not known yet']);
  assert.deepEqual(says({ seen: { lit: 0, of: 0, not: 0 } }), ['No home in view', 'Move the map, or change the filters']);
  assert.deepEqual([says({ t: 5, day: 1, seen: { lit: 0, of: 2, not: 1 } }), says({ t: 22, day: 1, seen: { lit: 0, of: 2, not: 1 } })], [['Before sunrise', '3 homes in view'], ['After sunset', '3 homes in view']]);
  assert.deepEqual(says({}), ['Loading', 'The sun over the homes'], 'before anything is known');
  assert.deepEqual(says({ home: home() }), ['Voorbeeldstraat 12', 'Sun until 15:00']);
  assert.deepEqual(says({ home: unset({ rooms: unset().rooms.slice(1, 2) }) }), ['Voorbeeldstraat 12', 'South-east side: sun until 15:00'], 'which side is said while nobody knows the room');
  assert.deepEqual(says({ home: unset({ rooms: [{ key: '180', name: 'South, 8 m', side: true, sky: sky(GARDEN), walls: [] }] }) })[1], 'South side, 8 m: sun until 15:00', 'one of two that look the same way');
  assert.deepEqual(says({ home: unset({ rooms: [...unset().rooms, { key: 'terrace', name: 'Terrace', sky: sky(GARDEN), walls: [] }] }), room: 4 })[1], 'Terrace: sun until 15:00', 'a room that is known all the same');
  assert.deepEqual(says({ home: home({ rooms: [], why: 'Not worked out yet.' }) }), ['Voorbeeldstraat 12', 'Not worked out yet.']);
  assert.deepEqual(S.at(sheet({ day: 355, t: 12.5 })), ['21 Dec', '12:30']);
});

test('the homes’ sun that did not come: said, with a way to ask again; a home that is picked has its own all the same', () => {
  const html = S.who(sheet({ lost: 'No connection' }), link);
  assert.equal(words(html), 'No connection Try again');
  assert.match(html, /<a role="button" href="" data-again="">Try again<\/a>/);
  assert.equal(words(S.who(sheet({ lost: 'No connection', home: home() }), link)), 'Voorbeeldstraat 12 Sun until 15:00');
});

test('while nobody knows its living room, every answer is of any of its sides, and names the one with the sun', () => {
  const at = (day: number, t: number, room = 0) => S.says(sheet({ home: unset(), day, t, room }))[1];
  assert.equal(at(172, 13.5), 'South-east side: sun until 15:00');
  assert.match(at(172, 18), /^North-west side: sun until 2\d:\d0$/, 'an evening in June: the side it is on then');
  assert.deepEqual([at(172, 5.5), at(172, 5.5, 1), at(172, 5.5, 2)], ['South-east side: sun from 5:50', 'South-east side: sun from 5:50', 'North-west side: sun from 15:40'], 'on none yet: the first to get it');
  assert.match(at(355, 15.5), /^No sun on any side since 1\d:\d0$/, 'on none any more');
  assert.deepEqual([at(355, 7), at(355, 20), at(355, 20, 1)], ['Before sunrise', 'After sunset', 'After sunset']);
  // Of two in the sun, the one that keeps it longest: over the whole day the words and the yellow are of one mind.
  for (const day of [1, 60, 100, 172, 230, 274, 355]) for (let t = 6; t < 21.5; t += 0.25) {
    const s = sheet({ home: unset(), day, t }), [, words] = S.says(s), lit = S.lit(s), until = /until (\d+:\d\d)/.exec(words)?.[1];
    assert.equal(until !== undefined, lit, `day ${day} at ${t}: ${words}`);
    const each = [1, 2, 3].map((room) => S.says({ ...s, room })[1]), sunny = each.flatMap((w) => /until (\d+:\d\d)/.exec(w)?.[1] ?? []);
    if (until && sunny.length) assert.ok(sunny.every((u) => u.padStart(5, '0') <= until.padStart(5, '0')), `day ${day} at ${t}: ${words}, of ${each.join('; ')}`);
  }
  // The three moments say what the dot does then, whatever the moment it was picked at: no side was chosen for him.
  const moments = (day: number, t: number) => words(S.moments(sheet({ home: unset(), day, t }), link));
  assert.equal(moments(274, 18), moments(355, 12.5));
  assert.equal(moments(172, 13.5), 'Winter lunch 21 Dec, 12:30 Sun Home from work 1 Oct, 18:00 Sun Summer evening 21 Jun, 20:00 Sun');
});

test('the square beside the pressed room is yellow in the sun and grey out of it', () => {
  assert.deepEqual([S.lit(sheet({ home: home() })), S.lit(sheet({ home: home(), t: 18 })), S.lit(sheet({ home: home(), t: 18, room: 1 })), S.lit(sheet()), S.lit(sheet({ home: home({ rooms: [] }) }))], [true, false, true, false, false]);
});

test('the homes of one building: those at its very spot and those its outline holds, each once and in turn', () => {
  const L = lambertKit(), at = (x: number, y: number, ...ids: string[]) => { const [lat, lon] = L.toWgs(157100 + x, 192207 + y); return [ids[0]!, lat, lon, 0, '', [], ids.slice(1)] as [string, number, number, ...unknown[]]; };
  const ring: Array<[number, number]> = [[-5, -6], [5, -6], [5, 6], [-5, 6]], [lat, lon] = L.toWgs(157100, 192207), h = home({ id: 'p_b', x: 157100, y: 192207, lat, lon, ring });
  const spots = [at(-3, 2, 'p_in'), at(0, 0, 'p_a', 'p_b'), at(8, 0, 'p_beside'), at(-3, 400, 'p_far')], all = S.mates(h, spots, L.toLambert);
  assert.deepEqual(all, ['p_in', 'p_a', 'p_b']);
  assert.deepEqual(all.map((id) => S.nextOf({ ...h, id }, all)), [[3, 'p_a'], [3, 'p_b'], [3, 'p_in']], 'round and round');
  assert.deepEqual(S.mates({ ...h, ring: [] }, spots, L.toLambert), ['p_a', 'p_b'], 'no outline: its spot alone');
  assert.deepEqual(S.mates({ ...h, id: 'p_off' }, spots, L.toLambert), ['p_off', 'p_in', 'p_a', 'p_b'], 'one the filters leave out is still one of them');
  assert.equal(S.nextOf(h, S.mates({ ...h, ring: [] }, [at(0, 0, 'p_b')], L.toLambert)), null, 'alone in it');
});

test('the rooms are links, one pressed, and beside them where a person says more', () => {
  const html = S.rooms(sheet({ home: home({ ask: ['/p/p_g/rooms', 'Set its rooms'], known: false }), room: 1, here: [3, 'p_next'] }), link);
  assert.deepEqual([...html.matchAll(/data-room="(\d)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => m.slice(1)), [['0', 'false', 'Living room'], ['1', 'true', 'Bedroom']]);
  assert.match(html, /<div role="group" aria-label="Whose sun"><a role="button" href="\/m\?room=living"/);
  assert.match(html, /<\/div> <a class="ms-ask" href="\/p\/p_g\/rooms">Set its rooms<\/a>/, 'beside the row, always in sight');
  assert.match(S.rooms(sheet({ home: home({ ask: ['/x', 'Change', 'its rooms'] }) }), link), />Change<span class="vh"> its rooms<\/span><\/a>/, 'short for the eye, whole for the ear');
  const asks = (room: number, more: Record<string, unknown> = {}, href = '/p/p_g/rooms') => S.rooms(sheet({ home: home({ ask: [href, 'Change', 'its rooms'], known: true, ...more }), room }), link).match(/class="ms-ask" href="([^"]*)"/)![1];
  assert.deepEqual([asks(0), asks(1), asks(1, {}, '/p/p_g/rooms?h=mum')], ['/p/p_g/rooms?room=living', '/p/p_g/rooms?room=bedroom', '/p/p_g/rooms?h=mum&amp;room=bedroom'], 'Change opens the room whose sun is shown');
  assert.doesNotMatch(html, /data-next/, 'the next home of its building stands beside its name');
  assert.equal(words(S.rooms(sheet(), link)), 'Living room One of its sides Not known', 'with none picked, what the dots say');
  assert.deepEqual([...S.rooms(sheet(), link).matchAll(/class="k(\d)"/g)].map((m) => Number(m[1])), [2, 1, 4, 3, 0], 'each in the sun and out of it');
  assert.doesNotMatch(S.rooms(sheet({ home: home({ rooms: [] }) }), link), /role="group"/, 'no empty row');
});

test('its name leads to its page, its number is never cut, and beside it is the next home of its building', () => {
  const who = (over: Partial<SunHome> = {}, more: Partial<Sheet> = {}) => S.who(sheet({ home: home(over), ...more }), link);
  assert.match(who(), /^<span class="ms-ln"><a class="ms-name" href="\/p\/p_g"><b>Voorbeeldstraat<\/b> <b class="no">12<\/b><svg/);
  assert.match(who({ name: 'Rue <b> & "x"', no: '' }), /<a class="ms-name" href="\/p\/p_g"><b>Rue &lt;b&gt; &amp; &quot;x&quot;<\/b><svg/);
  assert.match(who({}, { from: true }), /^<span class="ms-ln"><span class="ms-name"><b>Voorbeeldstraat<\/b> <b class="no">12<\/b><\/span><\/span>/, 'from its own page: the way back is above, the name leads nowhere new');
  assert.match(who({}, { here: [3, 'p_next'] }), /<a role="button" class="ms-next" href="\/m\?tap=p_next&amp;room=" data-next="p_next">Next of 3<span class="vh"> homes in this building<\/span><\/a><\/span> <span class="ms-say">/);
  assert.doesNotMatch(who({}, { here: [1, 'p_g'] }), /data-next/);
});

test('three moments worth a look, each with what there is at it, and which of them it is now', () => {
  assert.equal(words(S.moments(sheet({ home: home() }), link)), 'Winter lunch 21 Dec, 12:30 Sun Home from work 1 Oct, 18:00 No sun Summer evening 21 Jun, 20:00 No sun', 'with its hour: an hour before may have it');
  assert.equal(words(S.moments(sheet({ home: home(), room: 1 }), link)), 'Winter lunch 21 Dec, 12:30 No sun Home from work 1 Oct, 18:00 Sun Summer evening 21 Jun, 20:00 Sun', 'of the room that is pressed');
  assert.equal(words(S.moments(sheet({ then: [1200, 7, 0] }), link)), 'Winter lunch 21 Dec: 1.200 in sun Home from work 1 Oct: 7 in sun Summer evening 21 Jun: 0 in sun');
  assert.match(S.moments(sheet({ then: [1200, 7, 0] }), link), /<b>Home from work<\/b> <span><span class="vh">1 Oct: <\/span>7 in sun</, 'a count leaves no room for its day: that is for the ear');
  assert.equal(words(S.moments(sheet(), link)), 'Winter lunch 21 Dec Home from work 1 Oct Summer evening 21 Jun', 'not counted yet: no number');
  const on = (day: number, t: number) => [...S.moments(sheet({ day, t }), link).matchAll(/aria-pressed="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual([on(355, 12.5), on(355, 12.7), on(274, 18), on(172, 20)], [['true', 'false', 'false'], ['false', 'false', 'false'], ['false', 'true', 'false'], ['false', 'false', 'true']]);
  assert.match(S.moments(sheet(), link), /href="\/m\?sun=355-1230" data-moment="0"/);
});

test('it is sent to the phone as its own source, and leans on nothing but the sums', () => {
  const theirs = runInNewContext(`const __name = (f) => f; (${sheetKit})(K)`, { K }) as typeof S;
  for (const s of [sheet({ seen: { lit: 1, of: 2, not: 3 } }), sheet({ home: home({ ask: ['/x', 'Set its rooms'] }), room: 1, here: [2, 'p_b'] }), sheet({ home: unset() }), sheet({ home: unset(), t: 18 })]) {
    assert.deepEqual([theirs.who(s, link), theirs.rooms(s, link), theirs.moments(s, link), theirs.when(s), theirs.lit(s)], [S.who(s, link), S.rooms(s, link), S.moments(s, link), S.when(s), S.lit(s)]);
  }
});
