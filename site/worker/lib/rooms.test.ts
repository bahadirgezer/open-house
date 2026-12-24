import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { anchorsOf, buildingOf, fiveOf, floorSet, heirs, layersOf, likely, lookedBefore, noteNow, saidOn, samePhoto, standing, touchedRooms, touchOfBefore, type Anchor, type HomeReading, type Kind, type Known, type Layer, type Made, type ReadRoom, type RoomNow, type RoomTouch, type Row, type Said, type Seen, type Shot, type SidesRead } from './rooms.ts';
import { FX, GARDEN, SIDE, STEPPED, STREET } from './sun-fixture.ts';
import { keyOf } from './sides.ts';
import type { Side } from './sun-kit.ts';

const S = FX.row.sides, [E, G, ST] = [SIDE, GARDEN, STREET].map((n) => keyOf(S[n]!)) as [string, string, string];
/** The print of a made-up photo: far from every other. `near`: the same photo at another size, some bits off. */
const P = (name: string | number) => createHash('md5').update(String(name)).digest('hex');
const near = (print: string, bits: number) => { const b = [...BigInt(`0x${print}`).toString(2).padStart(128, '0')]; for (let i = 0; i < bits; i++) b[i * 11] = b[i * 11] === '1' ? '0' : '1'; return BigInt(`0b${b.join('')}`).toString(16).padStart(32, '0'); };

type Made1 = [name: string, is: Kind | Kind[], photos: Array<string | number>, over?: Partial<ReadRoom>];
/** A reading with these rooms, in the order given; a photo is told by its name, and `rest` are photos of no room. */
function reading(at: number, rooms: Made1[], rest: Array<[string | number, string]> = [], over: Record<string, Partial<Shot>> = {}): HomeReading {
  let n = 0;
  const shot = (name: string | number, where: string): Shot => ({ n: ++n, print: P(name), url: `https://img.test/${name}.jpg`, w: 1500, h: 1000, in: where, window: false, sees: null, shows: null, real: 'photo', of: 'this', ...over[name] });
  const all = rooms.map(([name, is, , o], i): ReadRoom => ({ id: `r${i + 1}`, is: [is].flat(), name, floor: null, m2: null, from: 'photos', seen: null, says: null, light: null, why: null, ...o }));
  const photos = [...rooms.flatMap(([, , its], i) => its.map((p) => shot(p, `r${i + 1}`))), ...rest.map(([p, where]) => shot(p, where))];
  return { at, shows: 'one home', rooms: all, photos, flags: [], missing: [], unsure: [], rang: [], all: photos.length };
}
const known = (over: Partial<Known> = {}): Known => ({ home: 'p_a', house: false, top: 4, shown: 1, sides: S, reading: null, state: over.reading ? 'yes' : 'soon', newer: false, ads: ['https://img.test/a.jpg', 'https://img.test/b.jpg'], read: null, rows: [], map: {}, ...over });
const read = (over: Partial<SidesRead>): SidesRead => ({ at: 5, of: null, were: {}, rooms: {}, left: {}, notes: {}, looks: {}, kept: [], floor: null, floor_from: null, ...over });
const note = (sides: string[], over: Record<string, unknown> = {}) => ({ sides, ad: null, says: [], sure: 90, how: 'view', named: null, photos: [], why: 'Seen.', ...over }) as SidesRead['notes'][string];
const row = (five: Row['five'], over: Partial<Row> = {}): Row => ({ id: 'p_a', at: 100, who: 'ann', building: null, floor: null, five, said: null, ...over });
const shown = (k: Known) => standing(k).rooms.map((r) => `${r.id} ${r.name}: ${r.sides.map((n) => keyOf(k.sides[n]!)).join('+') || '-'} ${r.by ?? ''}${r.guess ? '?' : ''}${r.end ? ` ${r.end}` : ''}`.trim());
const by = (k: Known, id: string): RoomNow => { const r = standing(k).rooms.find((q) => q.id === id); assert.ok(r, `${id} is there: ${shown(k).join(' | ')}`); return r; };

/** The home with what a touch wrote, as the row will hold it. */
function after(k: Known, t: RoomTouch, o: { who?: string; at?: number; seen?: Seen } = {}): Known {
  const at = o.at ?? Math.max(0, ...k.rows.map((r) => r.at)) + 10, who = o.who ?? 'ann', made = touchedRooms(k, t, who, at, o.seen ?? null);
  assert.ok('layers' in made, JSON.stringify(made));
  return written(k, made.layers, who, at);
}
function written(k: Known, layers: Layer[], who: string, at: number): Known {
  const own = k.rows.find((r) => r.id === k.home), said: Said = { at, layers, five: {}, did: [] }, its: Row = { id: k.home, at, who, building: own?.building ?? null, floor: own?.floor ?? null, five: own?.five ?? {}, said };
  const next = { ...k, rows: [...k.rows.filter((r) => r.id !== k.home), its] };
  its.five = said.five = fiveOf(next);
  return JSON.parse(JSON.stringify(next)) as Known;       // as it comes out of the table
}
const NEW = 'habcd1234';

// ---------------------------------------------------------------- photos

test('two photos are one when their prints are at most ten bits apart, and an address is only itself', () => {
  assert.ok(samePhoto(P(1), P(1)));
  assert.ok(samePhoto(P(1), near(P(1), 10)));
  assert.ok(!samePhoto(P(1), near(P(1), 11)));
  assert.ok(!samePhoto(P(1), P(2)));
  assert.ok(samePhoto('https://a/1.jpg', 'https://a/1.jpg'));
  assert.ok(!samePhoto('https://a/1.jpg', P(1)));
});

// ---------------------------------------------------------------- the rooms there are

test('a home nobody has read has the fixed rooms, and a garden only of a house, on the ground, or where somebody said so', () => {
  assert.deepEqual(shown(known()), ['living Living room: -', 'kitchen Kitchen: -', 'terrace Terrace: -', 'bedroom Bedroom: -']);
  const has = (k: Known) => standing(k).rooms.some((r) => r.id === 'garden');
  assert.ok(has(known({ house: true })) && has(known({ shown: 0 })) && has(known({ read: read({ rooms: { garden: [G] } }) })) && has(known({ rows: [row({ garden: [G] })] })));
  assert.ok(!has(known({ rows: [row({ living: [G] })] })));
  const s = standing(known());
  assert.deepEqual([s.of, s.read, s.all, s.photos.map((p) => [p.n, p.print, p.in])], ['', 'soon', 2, [[1, null, 'unsorted'], [2, null, 'unsorted']]]);
});

test('a home that was read has its own rooms: the living room first, then the kitchen, outdoors, bedrooms, the rest; and first of a room\'s photos those with something to see outside', () => {
  const k = known({ reading: reading(9, [['Hall', 'hall', [1]], ['Bedroom 1', 'bedroom', [2, 3]], ['Terrace', 'terrace', [4]], ['Living room and kitchen', ['living', 'kitchen'], [5, 6]], ['Bedroom 2', 'bedroom', [7]]], [['f', 'front']], { 3: { window: true, sees: 'gardens' }, 2: { window: true } }) });
  const s = standing(k);
  assert.deepEqual(s.rooms.map((r) => r.name), ['Living room and kitchen', 'Terrace', 'Bedroom 1', 'Bedroom 2', 'Hall']);
  assert.deepEqual(by(k, 'r2').photos, [3, 2]);
  assert.deepEqual([s.of, s.read, s.photos.at(-1)!.in], ['p_a@9', 'yes', 'front']);
});

// ---------------------------------------------------------------- which room is which

const anchor = (is: Kind | Kind[], name: string, photos: Array<string | number>): Anchor => ({ is: [is].flat(), name, photos: photos.map(P) });
const heirsIn = (were: Record<string, Anchor>, r: HomeReading) => Object.fromEntries(heirs(were, r.rooms, r.photos.map((p) => ({ ...p, flag: null }))));

test('a room is found again by its photos, whatever it is called now', () => {
  assert.deepEqual(heirsIn({ r1: anchor('bedroom', 'Bedroom 1', [1, 2]), r2: anchor('bedroom', 'Bedroom 2', [3]) }, reading(2, [['Bedroom 1', 'bedroom', [3, 4]], ['Bedroom 2', 'bedroom', [1]]])), { r1: 'r2', r2: 'r1' });
  assert.deepEqual(heirsIn({ r1: { ...anchor('bedroom', 'B', []), photos: [near(P(7), 6)] } }, reading(2, [['Bedroom 1', 'bedroom', [1]], ['Bedroom 2', 'bedroom', [7]]])), { r1: 'r2' });
});

test('a room of its own kind goes before one of another that has more of its photos, and a room that is asked a side is never a hall', () => {
  assert.deepEqual(heirsIn({ r1: anchor('living', 'Living room', [1, 2, 3]) }, reading(2, [['Hall', 'hall', [1, 2]], ['Living room', 'living', [3]]])), { r1: 'r2' });
  assert.deepEqual(heirsIn({ r1: anchor('living', 'Living room', [1]) }, reading(2, [['Hall', 'hall', [1]], ['Bedroom', 'bedroom', [2]]])), {});
  assert.deepEqual(heirsIn({ r1: anchor('office', 'Study', [1]) }, reading(2, [['Bedroom 3', 'bedroom', [1]]])), { r1: 'r1' }, 'a study that is a bedroom now');
  assert.deepEqual(heirsIn({ r1: anchor('balcony', 'Balcony', [1]) }, reading(2, [['Living room', 'living', [2]], ['Terrace', 'terrace', [1]]])), { r1: 'r2' }, 'one reader\'s balcony');
});

test('two rooms that are one open space now both go there; two bedrooms never do', () => {
  const open = reading(2, [['Living room and kitchen', ['living', 'kitchen'], [1, 2, 3]], ['Bedroom 1', 'bedroom', [4, 5]]]);
  assert.deepEqual(heirsIn({ r1: anchor('living', 'Living room', [1, 2]), r2: anchor('kitchen', 'Kitchen', [3]) }, open), { r1: 'r1', r2: 'r1' });
  assert.deepEqual(heirsIn({ r1: anchor('bedroom', 'Bedroom 1', [4]), r2: anchor('bedroom', 'Bedroom 2', [5]) }, open), { r1: 'r2' });
});

test('a room without photos goes by its name, else to the first of its kind that is nobody\'s; so all of them are looked up at once', () => {
  const now = reading(2, [['Bedroom 1', 'bedroom', [1]], ['Guest room', 'bedroom', [], { from: 'plan' }], ['Attic room', 'bedroom', [], { from: 'words' }]]);
  assert.deepEqual(heirsIn({ a: anchor('bedroom', 'Bedroom 1', [1]), b: anchor('bedroom', 'Attic room', []), c: anchor('bedroom', 'Bedroom 3', []) }, now), { a: 'r1', b: 'r3', c: 'r2' });
  assert.deepEqual(heirsIn({ a: anchor('terrace', 'Main terrace', [9]), b: anchor('terrace', 'Small terrace at the back', []) }, reading(2, [['Main terrace', 'terrace', [9]]])), { a: 'r1' });
});

test('a room whose photos are all gone is found by its kind only where nothing else can be meant', () => {
  const now = reading(2, [['Living room', 'living', [1]], ['Bedroom 1', 'bedroom', [2]], ['Bedroom 2', 'bedroom', [3]]]);
  assert.deepEqual(heirsIn({ a: anchor('living', 'Living room', ['old']), b: anchor('bedroom', 'Bedroom 1', ['older']) }, now), { a: 'r1' });
  assert.deepEqual(heirsIn({ a: anchor('living', 'Living room', ['old']), b: anchor('living', 'Front room', ['older']) }, now), {});
});

// ---------------------------------------------------------------- the sides that were read

test('what was read of the five fixed rooms settles by kind: a garden on a court, a terrace on the only garden, a kitchen in the open space', () => {
  const five = read({ rooms: { living: [ST], kitchen: [ST], garden: [G] }, notes: { living: note([ST]), kitchen: note([ST]), garden: note([G]) } });
  const k = known({ house: true, read: five, reading: reading(9, [['Living room and kitchen', ['living', 'kitchen'], [1]], ['Courtyard', 'court', [2]], ['Bedroom', 'bedroom', [3]]]) });
  assert.deepEqual(shown(k), [`r1 Living room and kitchen: ${ST} photos`, `r2 Courtyard: ${G} photos`, 'r3 Bedroom: -']);
  const only = known({ read: read({ rooms: { terrace: [G] } }), reading: reading(9, [['Garden', 'garden', [1]]]) });
  assert.deepEqual(shown(only), [`r1 Garden: ${G} photos`]);
  const both = known({ read: read({ rooms: { terrace: [E], garden: [G] } }), reading: reading(9, [['Garden', 'garden', [1]]]) });
  assert.deepEqual(shown(both), [`r1 Garden: ${G} photos`], 'where both come to one, the garden\'s stand');
});

test('what was read of a reading\'s own rooms is told by its ids, and by its photos when the home was read again since', () => {
  const was = reading(9, [['Living room', 'living', [1]], ['Bedroom 1', 'bedroom', [2]], ['Bedroom 2', 'bedroom', [3]]]), again = reading(20, [['Living room', 'living', [1]], ['Bedroom 1', 'bedroom', [3]], ['Bedroom 2', 'bedroom', [2]]]);
  const its = read({ of: 9, were: { r1: anchor('living', 'Living room', [1]), r2: anchor('bedroom', 'Bedroom 1', [2]), r3: anchor('bedroom', 'Bedroom 2', [3]) }, rooms: { r1: [ST], r2: [G] }, left: { r3: 'unsure' }, notes: { r1: note([ST]), r2: note([G]), r3: note([E], { sure: 60 }) } });
  assert.deepEqual(shown(known({ reading: was, read: its })), [`r1 Living room: ${ST} photos`, `r2 Bedroom 1: ${G} photos`, `r3 Bedroom 2: ${E} photos?`]);
  const now = known({ reading: again, read: its });
  assert.deepEqual(shown(now), [`r1 Living room: ${ST} photos`, `r2 Bedroom 1: ${E} photos?`, `r3 Bedroom 2: ${G} photos`]);
  assert.deepEqual([by(now, 'r2').left, by(now, 'r2').suggested], ['unsure', [SIDE]]);
});

test('a room whose side is not certain stands on the best guess, and is still open: no word of a person, no side that is sure and none of the map gives way to it', () => {
  const rooms = reading(9, [['Living room', 'living', [1]], ['Bedroom 1', 'bedroom', [2]], ['Bedroom 2', 'bedroom', [3]], ['Terrace', 'terrace', [4]]]), its = read({ of: 9, were: {}, rooms: { r1: [ST] }, left: { r2: 'unsure', r3: 'differs', r4: 'missing' },
    notes: { r1: note([ST]), r2: note([E], { sure: 60 }), r3: note([G], { says: [90], ad: 'differs' }) } });
  const k = known({ reading: rooms, read: its }), of = (id: string, q = k) => { const r = by(q, id); return [r.sides, r.by, r.guess, r.left]; };
  assert.deepEqual([of('r1'), of('r2'), of('r3'), of('r4')], [[[STREET], 'photos', false, null], [[SIDE], 'photos', true, 'unsure'], [[GARDEN], 'photos', true, 'differs'], [[], null, false, 'missing']]);
  assert.deepEqual(of('r2', after(k, { do: 'sides', room: 'r2', sides: [E] })), [[SIDE], 'hand', false, null], 'to say yes to a guess is an answer');
  assert.deepEqual(of('r2', after(k, { do: 'end', room: 'r2', end: 'unseen' })), [[], 'hand', false, null], 'and so is that nobody can tell');
  assert.deepEqual(touchOfBefore(k, { room: 'bedroom', side: ST, on: true }), { do: 'sides', room: 'r2', sides: [ST] }, 'a side said on the page of before takes the place of a guess, and does not join it');
  assert.deepEqual(touchOfBefore(k, { room: 'bedroom', side: G, on: true }), { do: 'sides', room: 'r3', sides: [G] }, 'and is said of the bedroom that was guessed to be on it');
  const garden = known({ house: true, map: { garden: [G] }, reading: reading(9, [['Garden', 'garden', [1]]]), read: read({ of: 9, left: { r1: 'unsure' }, notes: { r1: note([G]) } }) });
  assert.deepEqual([by(garden, 'r1').by, by(garden, 'r1').guess], ['map', false]);
  assert.deepEqual([null, 79, 60, 59, 33].map((sure) => likely(sure)), ['probably', 'probably', 'probably', 'perhaps', 'perhaps'], 'how sure its reader is of it, in a word');
});

test('the map says where a house has its garden, under its photos, and not where they show another side of it', () => {
  const k = (over: Partial<Known>) => known({ house: true, map: { garden: [G] }, reading: reading(9, [['Garden', 'garden', [1]]]), ...over });
  assert.deepEqual([by(k({}), 'r1').sides, by(k({}), 'r1').by], [[GARDEN], 'map']);
  assert.deepEqual(by(k({ read: read({ of: 9, rooms: { r1: [E] }, notes: { r1: note([E]) } }) }), 'r1').by, 'photos');
  const other = by(k({ read: read({ of: 9, left: { r1: 'unsure' }, notes: { r1: note([E]) } }) }), 'r1'); assert.deepEqual([other.sides, other.by, other.guess], [[SIDE], 'photos', true]);
});

test('the numbers in a sentence are those the photos have now', () => {
  const now = standing(known({ reading: reading(9, [['Living room', 'living', ['c', 'a']], ['Kitchen', 'kitchen', ['b']]]) })).photos, n = (why: string) => noteNow(note([], { why, photos: [[4, P('a')], [5, P('b')], [7, 'https://img.test/c.jpg'], [9, P('gone')]] }), now).why;
  assert.equal(n('Photo 4 shows it, and photos 5 and 7 too.'), 'Photo 2 shows it, and photos 3 and 1 too.');
  assert.equal(n('In photos 4, 5 and 9 there are gardens; 3 floors.'), 'In photos 2 and 3 there are gardens; 3 floors.');
  assert.equal(n('Photo 9 shows a wall.'), 'A photo of before shows a wall.');
  assert.equal(n('Seen in photo 4 (the 4th window).'), 'Seen in photo 2 (the 4th window).');
});

// ---------------------------------------------------------------- the floor a room is on

test('a flat on two floors: each room is as many floors above the home\'s as the reading puts it, never above the roof, and only sides free there are its own', () => {
  const r = reading(9, [['Garage', 'garage', [8], { floor: 0 }], ['Living room', 'living', [1], { floor: 1 }], ['Bedroom', 'bedroom', [2], { floor: 3 }], ['Attic', 'attic', [3], { floor: 9 }]]);
  const k = known({ shown: 1, top: 4, sides: STEPPED, reading: r });
  assert.deepEqual(['r2', 'r3', 'r4'].map((id) => by(k, id).level), [1, 3, 4]);
  assert.ok(!by(k, 'r2').can.includes(SIDE) && by(k, 'r3').can.includes(SIDE));
  const house = known({ house: true, top: 2, reading: r });
  assert.deepEqual(['r2', 'r3', 'r4'].map((id) => by(house, id).level), [1, 2, 2]);
  assert.deepEqual([by(known({ house: true }), 'bedroom').level, by(known({ house: true }), 'living').level], [1, 0]);
  const below = reading(9, [['Living room', 'living', [1], { floor: -1 }]]);
  assert.equal(by(known({ house: true, reading: below }), 'r1').level, 0);
});

// ---------------------------------------------------------------- what a person said, on the rooms of before

const TWO = (over: Partial<Known> = {}): Known => known({ reading: reading(9, [['Living room', 'living', [1]], ['Kitchen', 'kitchen', [2]], ['Bedroom 1', 'bedroom', [3]], ['Bedroom 2', 'bedroom', [4]]]), ...over });

test('what was said of the five stands over the photos on the rooms they are now', () => {
  const k = TWO({ rows: [row({ living: [G], kitchen: [] })], read: read({ of: 9, rooms: { r1: [ST], r2: [ST] } }) });
  assert.deepEqual(shown(k).slice(0, 2), [`r1 Living room: ${G} hand`, `r2 Kitchen: ${ST} photos`]);
  assert.deepEqual([by(k, 'r2').denied, by(k, 'r1').who, by(k, 'r1').at], [true, 'ann', 100], 'that there is none is told, and takes nothing its photos show away');
});

test('each side said of "bedroom" goes to a bedroom of its own: the one read on it, else an open one, else the least sure', () => {
  const beds = (sides: string[], r: Partial<SidesRead>) => shown(TWO({ rows: [row({ bedroom: sides })], read: read({ of: 9, ...r }) })).slice(2).map((s) => s.replace(/^r\d Bedroom /, ''));
  assert.deepEqual(beds([ST], { rooms: { r3: [G], r4: [ST] } }), [`1: ${G} photos`, `2: ${ST} hand`]);
  assert.deepEqual(beds([G, ST], { rooms: { r3: [ST] } }), [`1: ${ST} hand`, `2: ${G} hand`]);
  assert.deepEqual(beds([G, ST], { rooms: { r3: [G], r4: [G] }, notes: { r3: note([G], { sure: 88 }), r4: note([G], { sure: 96 }) } }), [`1: ${ST} hand`, `2: ${G} hand`]);
  assert.deepEqual(beds([E], { rooms: { r3: [G], r4: [G] }, notes: { r3: note([G], { sure: 96 }), r4: note([G], { sure: 88 }) } }), [`1: ${G} photos`, `2: ${E} hand`]);
  assert.deepEqual(beds([E, G, ST], {}).length, 2);
  assert.deepEqual(new Set(standing(TWO({ rows: [row({ bedroom: [E, G, ST] })] })).rooms.slice(2).flatMap((r) => r.sides)), new Set([SIDE, GARDEN, STREET]), 'none is lost when bedrooms run out');
});

test('a side said of a room the reading does not have stands as a room of its own; that there is none does not', () => {
  const k = TWO({ rows: [row({ terrace: [G], garden: [] })] }), its = standing(k).rooms.find((r) => r.is[0] === 'terrace')!;
  assert.deepEqual([its.name, its.sides, its.by, its.from, its.photos], ['Terrace', [GARDEN], 'hand', 'hand', []]);
  assert.match(its.id, /^h[0-9a-f]{8}$/);
  assert.equal(its.id, standing(k).rooms.find((r) => r.is[0] === 'terrace')!.id, 'the same each time');
  assert.equal(standing(k).rooms.length, 5);
});

// ---------------------------------------------------------------- one touch

const said = (k: Known, t: RoomTouch, o: Parameters<typeof after>[2] = {}): Made => touchedRooms(k, t, o.who ?? 'ann', o.at ?? 1000, o.seen ?? null);

test('a side a person says stands over the photos; saying it twice is once; taken back, the photos stand again', () => {
  const k = TWO({ read: read({ of: 9, rooms: { r1: [ST] } }) }), one = after(k, { do: 'sides', room: 'r1', sides: [G, E] });
  assert.deepEqual([by(one, 'r1').sides, by(one, 'r1').by], [[SIDE, GARDEN].sort((a, b) => a - b), 'hand']);
  assert.deepEqual(said(one, { do: 'sides', room: 'r1', sides: [E, G] }), { same: 'r1' });
  assert.deepEqual(by(after(one, { do: 'sides', room: 'r1', sides: [] }), 'r1').by, 'photos');
  assert.deepEqual(said(k, { do: 'sides', room: 'r1', sides: [] }), { same: 'r1' });
  const none = after(one, { do: 'end', room: 'r1', end: 'unseen' });
  assert.deepEqual([by(none, 'r1').sides, by(none, 'r1').end, by(none, 'r1').by], [[], 'unseen', 'hand']);
  assert.equal(by(after(none, { do: 'end', room: 'r1', end: 'none' }), 'r1').end, 'none');
});

test('a side it does not have, or that is built against on its floor, or of a hall, is refused in words', () => {
  const k = known({ sides: STEPPED, reading: reading(9, [['Living room', 'living', [1]], ['Hall', 'hall', [2]]]) }), no = (t: RoomTouch) => { const m = said(k, t); return 'no' in m ? m.no : m; };
  assert.equal(no({ do: 'sides', room: 'r1', sides: [E] }), 'That side is built against on the floor of this room');
  assert.equal(no({ do: 'sides', room: 'r1', sides: ['200'] }), 'Its building has no such side');
  assert.equal(no({ do: 'sides', room: 'r2', sides: [G] }), 'A room like this is asked no side');
});

test('a side said on a floor where it is free is not known on one where it is built against, and is told', () => {
  const up = after(known({ sides: STEPPED, shown: 3 }), { do: 'sides', room: 'living', sides: [E] }), down = { ...up, shown: 1 };
  assert.deepEqual([by(up, 'living').sides, by(up, 'living').closed], [[SIDE], []]);
  assert.deepEqual([by(down, 'living').sides, by(down, 'living').closed, by(down, 'living').by], [[], [SIDE], null]);
});

test('names, uses, joining and taking out', () => {
  let k = after(TWO(), { do: 'name', room: 'r3', name: '  Blue   room ' });
  assert.equal(by(k, 'r3').name, 'Blue room');
  assert.ok('no' in said(k, { do: 'name', room: 'r3', name: ' ' }) && 'no' in said(k, { do: 'name', room: 'r3', name: 'x‮y' }) && 'no' in said(k, { do: 'name', room: 'r3', name: 'x'.repeat(61) }));
  k = after(k, { do: 'is', room: 'r4', is: ['office'] });
  assert.deepEqual([by(k, 'r4').name, by(k, 'r4').is], ['Study', ['office']]);
  k = after(k, { do: 'is', room: 'r2', is: ['bedroom'] });
  assert.equal(by(k, 'r2').name, 'Bedroom');
  k = after(TWO(), { do: 'join', room: 'r2', into: 'r1' });
  assert.deepEqual([by(k, 'r1').name, by(k, 'r1').is, by(k, 'r1').photos, standing(k).rooms.length], ['Living room and kitchen', ['living', 'kitchen'], [1, 2], 3]);
  assert.deepEqual(said(k, { do: 'join', room: 'r2', into: 'r1' }), { same: 'r1' }, 'joined already');
  k = after(k, { do: 'sides', room: 'r2', sides: [G] });
  assert.deepEqual(by(k, 'r1').sides, [GARDEN], 'what is said of a part is said of the whole');
  k = after(TWO(), { do: 'out', room: 'r4' });
  assert.deepEqual([standing(k).rooms.map((r) => r.id), standing(k).photos.at(-1)!.in], [['r1', 'r2', 'r3'], 'unclear']);
  assert.deepEqual(said(k, { do: 'sides', room: 'r4', sides: [G] }), { again: { why: 'gone', room: null } });
});

test('of rooms that are one, a new side is the whole of it, whatever was said of each before', () => {
  let k = after(after(TWO(), { do: 'sides', room: 'r1', sides: [G] }), { do: 'sides', room: 'r2', sides: [ST] });
  k = after(k, { do: 'join', room: 'r2', into: 'r1' });
  assert.deepEqual(new Set(by(k, 'r1').sides), new Set([GARDEN, STREET]));
  k = after(k, { do: 'sides', room: 'r1', sides: [E] });
  assert.deepEqual(by(k, 'r1').sides, [SIDE]);
});

test('a room is added once, and a photo is put in it, or in a new one in one touch', () => {
  let k = after(TWO(), { do: 'add', is: ['bedroom'], id: NEW });
  assert.deepEqual([by(k, NEW).name, by(k, NEW).from, by(k, NEW).photos], ['Bedroom 3', 'hand', []]);
  assert.deepEqual(said(k, { do: 'add', is: ['bedroom'], id: NEW }), { same: NEW });
  assert.ok('no' in said(k, { do: 'add', is: ['bedroom'], id: 'r9' }));
  k = after(k, { do: 'move', photo: P(4), to: NEW });
  assert.deepEqual([by(k, NEW).photos, by(k, 'r4').photos], [[4], []]);
  assert.deepEqual(said(k, { do: 'move', photo: near(P(4), 3), to: NEW }), { same: NEW });
  k = after(k, { do: 'move', photo: P(4), to: 'front' });
  assert.equal(standing(k).photos[3]!.in, 'front');
  k = after(TWO(), { do: 'move', photo: P(1), to: 'new:office', id: NEW });
  assert.deepEqual([by(k, NEW).name, by(k, NEW).photos], ['Study', [1]]);
  assert.ok('no' in said(k, { do: 'move', photo: P(1), to: 'unsorted' }));
  assert.deepEqual(said(k, { do: 'move', photo: P('none'), to: 'r1' }), { again: { why: 'gone', room: null } });
  assert.equal(standing(after(k, { do: 'out', room: NEW })).photos[0]!.in, 'unclear');
});

// ---------------------------------------------------------------- what was said, when the home is read again

const AGAIN = reading(30, [['Living room', 'living', [1, 9]], ['Kitchen', 'kitchen', [2]], ['Bedroom 1', 'bedroom', [4]], ['Bedroom 2', 'bedroom', [3]]]);

test('what a person said finds its rooms in the next reading by their photos, also a photo they moved and a room they added', () => {
  let k = after(TWO(), { do: 'sides', room: 'r3', sides: [G] });
  k = after(k, { do: 'name', room: 'r4', name: 'Blue room' });
  k = after(k, { do: 'add', is: ['terrace'], id: NEW });
  k = after(k, { do: 'sides', room: NEW, sides: [E] });
  const now = { ...k, reading: AGAIN };
  assert.deepEqual(shown(now), ['r1 Living room: -', 'r2 Kitchen: -', `${NEW} Terrace: ${E} hand`, 'r3 Blue room: -', `r4 Bedroom 2: ${G} hand`]);
  const more = after(now, { do: 'sides', room: NEW, sides: [ST] });
  assert.deepEqual(by({ ...more, reading: { ...AGAIN, at: 40 } }, NEW).sides, [STREET], 'said again on the new page, and read once more');
});

test('a room that a person said something of and the next reading does not have stays, with those of its photos the home has', () => {
  const k = after(TWO(), { do: 'sides', room: 'r4', sides: [G] }), one = reading(30, [['Living room', 'living', [1, 2]], ['Bedroom', 'bedroom', [3]]], [[4, 'unclear']]), now = { ...k, reading: one };
  const its = standing(now).rooms.find((r) => r.by === 'hand')!;
  assert.deepEqual([its.name, its.sides, its.photos], ['Bedroom 2', [GARDEN], [4]]);
  const none = reading(30, [['Living room', 'living', [1]], ['Bedroom', 'bedroom', [3]], ['Attic room', 'bedroom', [7]]]), gone = standing({ ...k, reading: none });
  assert.ok(!gone.rooms.some((r) => r.by === 'hand'), 'its photos are gone with another home');
  assert.deepEqual([gone.lost, standing(now).lost, standing(k).lost], [['Bedroom 2'], [], []], 'and the page can say of which room that was');
  const named = after(k, { do: 'name', room: 'r4', name: 'Blue room' });
  assert.deepEqual(standing({ ...named, reading: none }).lost, ['Blue room']);
  assert.deepEqual(standing({ ...after(TWO(), { do: 'out', room: 'r4' }), reading: none }).lost, [], 'that there is no such room is what the page shows by itself');
});

test('a home that was read, taken apart and read by nobody yet: what was said stands on the fixed rooms', () => {
  const k = after(after(TWO(), { do: 'sides', room: 'r1', sides: [G] }), { do: 'sides', room: 'r3', sides: [ST] });
  assert.deepEqual(shown({ ...k, reading: null, state: 'soon' }), [`living Living room: ${G} hand`, 'kitchen Kitchen: -', 'terrace Terrace: -', `bedroom Bedroom: ${ST} hand`]);
});

test('what is said on a home nobody has read, moved photos too, stands when it is', () => {
  let k = after(known(), { do: 'sides', room: 'living', sides: [G] });
  k = after(k, { do: 'join', room: 'kitchen', into: 'living' });
  k = after(k, { do: 'move', photo: 'https://img.test/b.jpg', to: 'terrace' });
  k = after(k, { do: 'out', room: 'bedroom' });
  assert.deepEqual(shown(k), [`living Living room and kitchen: ${G} hand`, 'terrace Terrace: -']);
  const r = reading(30, [['Living room', 'living', ['a']], ['Kitchen', 'kitchen', ['c']], ['Terrace', 'terrace', ['d']], ['Bedroom', 'bedroom', ['b']]]), now = { ...k, reading: r };
  assert.deepEqual(shown(now), [`r1 Living room and kitchen: ${G} hand`, 'r3 Terrace: -', 'r4 Bedroom: -']);
  assert.deepEqual([standing(now).photos.map((p) => p.in), by(now, 'r4').denied], [['r1', 'r1', 'r3', 'r3'], true]);
  const back = after(k, { do: 'add', is: ['bedroom'], id: NEW });
  assert.ok(standing(back).rooms.some((r) => r.id === 'bedroom'), 'what was taken out is put back, not made twice');
});

/** A home nobody has read, with these photos. */
const UNREAD = (...ads: string[]): Known => known({ ads: ads.map((a) => `https://img.test/${a}.jpg`) });
const url = (name: string) => `https://img.test/${name}.jpg`;

test('a room added on a home nobody has read is one of those it has once it is: the one read on the side said, else one that is open; and stands by itself only where there are too few', () => {
  const k = after(after(UNREAD('a'), { do: 'add', is: ['bedroom'], id: NEW }), { do: 'sides', room: NEW, sides: [E] });
  const beds = (n: number, r: Partial<SidesRead> = {}) => shown({ ...k, reading: reading(30, [['Living room', 'living', ['a']], ...Array.from({ length: n }, (_, i): Made1 => [`Bedroom ${i + 1}`, 'bedroom', [`b${i}`]])]), state: 'yes', read: read({ of: 30, ...r }) }).slice(1);
  assert.deepEqual(beds(2), ['r2 Bedroom 1: -', `r3 Bedroom 2: ${E} hand`], 'the first is the one there was');
  assert.deepEqual(beds(2, { rooms: { r2: [E], r3: [G] } }), [`r2 Bedroom 1: ${E} hand`, `r3 Bedroom 2: ${G} photos`]);
  assert.deepEqual(beds(1, { rooms: { r2: [G] } }), [`r2 Bedroom 1: ${G} photos`, `${NEW} Bedroom 2: ${E} hand`], 'two were said');
  assert.deepEqual(beds(3), ['r2 Bedroom 1: -', `r3 Bedroom 2: ${E} hand`, 'r4 Bedroom 3: -']);
  // With a side for each of the two, each has its own.
  const both = after(k, { do: 'sides', room: 'bedroom', sides: [G] }), two = reading(30, [['Bedroom 1', 'bedroom', ['b']], ['Bedroom 2', 'bedroom', ['c']]]);
  assert.deepEqual(shown({ ...both, reading: two }), [`r1 Bedroom 1: ${G} hand`, `r2 Bedroom 2: ${E} hand`]);
  // A second terrace, that the reader calls a balcony.
  const t = after(after(after(UNREAD('a'), { do: 'add', is: ['terrace'], id: NEW }), { do: 'sides', room: NEW, sides: [E] }), { do: 'name', room: NEW, name: 'Roof' });
  assert.deepEqual(shown({ ...t, reading: reading(30, [['Terrace', 'terrace', ['a']], ['Balcony', 'balcony', ['b']]]) }), ['r1 Terrace: -', `r2 Roof: ${E} hand`]);
});

test('photos put in a room of a home nobody has read say which it is, before its kind does; and each stays in the room of that kind it is read in', () => {
  let k = after(UNREAD('a', 'b', 'c', 'd'), { do: 'sides', room: 'bedroom', sides: [E] });
  for (const p of ['b', 'c', 'd']) k = after(k, { do: 'move', photo: url(p), to: 'bedroom' });
  const r = reading(30, [['Living room', 'living', ['a']], ['Bedroom 1', 'bedroom', ['b', 'e']], ['Bedroom 2', 'bedroom', ['c', 'd']]]), now = { ...k, reading: r };
  assert.deepEqual(shown(now), ['r1 Living room: -', 'r2 Bedroom 1: -', `r3 Bedroom 2: ${E} hand`]);
  assert.deepEqual(standing(now).photos.map((p) => p.in), ['r1', 'r2', 'r2', 'r3', 'r3']);
  // One the reader saw elsewhere goes with the others.
  const more = after(k, { do: 'move', photo: url('a'), to: 'bedroom' });
  assert.deepEqual(standing({ ...more, reading: r }).photos.map((p) => p.in), ['r3', 'r2', 'r2', 'r3', 'r3']);
  // One that was added has the room its photos are of, and the one there was another.
  let two = after(UNREAD('a', 'b', 'c'), { do: 'move', photo: url('b'), to: 'new:bedroom', id: NEW });
  two = after(after(two, { do: 'sides', room: NEW, sides: [E] }), { do: 'sides', room: 'bedroom', sides: [G] });
  assert.deepEqual(shown({ ...two, reading: reading(30, [['Bedroom 1', 'bedroom', ['b']], ['Bedroom 2', 'bedroom', ['c']]]) }), [`r1 Bedroom 1: ${E} hand`, `r2 Bedroom 2: ${G} hand`]);
});

test('a photo put in a room that the reader does not have makes it stand, with that photo', () => {
  const k = after(UNREAD('a', 'b'), { do: 'move', photo: url('b'), to: 'terrace' }), none = { ...k, reading: reading(30, [['Living room', 'living', ['a']]], [['b', 'view']]) };
  assert.deepEqual(standing(none).rooms.map((r) => [r.name, r.from, r.photos]), [['Living room', 'photos', [1]], ['Terrace', 'hand', [2]]]);
  const read_ = after(TWO(), { do: 'move', photo: P(1), to: 'r4' }), next = { ...read_, reading: reading(30, [['Living room', 'living', [1]], ['Kitchen', 'kitchen', [2]], ['Bedroom', 'bedroom', [3]]], [[4, 'unclear']]) };
  assert.deepEqual(standing(next).rooms.map((r) => [r.name, r.photos]), [['Living room', []], ['Kitchen', [2]], ['Bedroom', [3]], ['Bedroom 2', [1, 4]]]);
});

test('a name and a side said of the bedroom of a home nobody has read go to one bedroom', () => {
  const k = after(after(UNREAD('a'), { do: 'sides', room: 'bedroom', sides: [E] }), { do: 'name', room: 'bedroom', name: 'Blue room' });
  assert.deepEqual(shown({ ...k, reading: TWO().reading, read: read({ of: 9, rooms: { r4: [E] } }) }).slice(2), ['r3 Bedroom 1: -', `r4 Blue room: ${E} hand`]);
});

test('a side said of the terrace of a home nobody has read goes to the terrace read on it, and one said of its garden too to another', () => {
  const two = reading(30, [['Balcony', 'balcony', ['a']], ['Terrace', 'terrace', ['b']]]), of = (r: Partial<Record<'terrace' | 'garden', string[]>>, looks: Partial<SidesRead> = {}) => shown(known({ house: true, reading: two, rows: [row(r)], read: read({ of: 30, ...looks }) }));
  assert.deepEqual(of({ terrace: [G] }, { rooms: { r1: [ST], r2: [G] } }), [`r1 Balcony: ${ST} photos`, `r2 Terrace: ${G} hand`]);
  assert.deepEqual(of({ terrace: [ST], garden: [G] }), [`r1 Balcony: ${ST} hand`, `r2 Terrace: ${G} hand`], 'a garden is sooner read as a terrace than as a balcony');
});

test('that there is no such room, said of one without photos, takes no room away whose photos come later: it is told', () => {
  const words = (at: number, its: Array<string | number>) => reading(at, [['Living room', 'living', [1]], ['Terrace', 'terrace', its, its.length ? {} : { from: 'words' }]]), k = after(known({ reading: words(9, []) }), { do: 'out', room: 'r2' });
  assert.deepEqual(shown(k), ['r1 Living room: -']);
  assert.deepEqual(shown({ ...k, reading: words(30, []) }), ['r1 Living room: -'], 'read again, and nothing to see of it');
  const now = { ...k, reading: words(30, [8]), read: read({ of: 30, rooms: { r2: [G] } }) };
  assert.deepEqual([shown(now), by(now, 'r2').denied], [['r1 Living room: -', `r2 Terrace: ${G} photos`], true]);
  // One that was seen in photos stays away, with them.
  const seen = after(known({ reading: words(9, [8]) }), { do: 'out', room: 'r2' });
  assert.deepEqual([shown({ ...seen, reading: words(30, [8, 7]) }), standing({ ...seen, reading: words(30, [8, 7]) }).photos.map((p) => p.in)], [['r1 Living room: -'], ['r1', 'unclear', 'unclear']]);
});

test('a room a person added without photos is the one of its kind that a later reading has and the one before had not; with another use than its photos are read in, it keeps the use', () => {
  const k = after(after(TWO(), { do: 'add', is: ['bedroom'], id: NEW }), { do: 'sides', room: NEW, sides: [E] }), three = (last: Array<string | number>) => reading(30, [['Living room', 'living', [1]], ['Bedroom 1', 'bedroom', last], ['Bedroom 2', 'bedroom', [3]], ['Bedroom 3', 'bedroom', [7]]]);
  assert.deepEqual(shown({ ...k, reading: three([4]) }), ['r1 Living room: -', 'r2 Bedroom 1: -', 'r3 Bedroom 2: -', `r4 Bedroom 3: ${E} hand`]);
  assert.deepEqual(shown({ ...k, reading: three([8]) }).length, 5, 'the photos of one are gone, so either may be it');
  const study = after(TWO(), { do: 'move', photo: P(4), to: 'new:office', id: NEW }), again = { ...study, reading: { ...TWO().reading!, at: 30 } };
  assert.deepEqual(standing(again).rooms.map((r) => [r.name, r.is, r.photos]), standing(study).rooms.map((r) => [r.name, r.is, r.photos]), 'as it was left');
  assert.deepEqual(standing(again).rooms.find((r) => r.is[0] === 'office')?.photos, [4]);
  const gone = after(study, { do: 'out', room: 'r4' });
  assert.deepEqual(shown({ ...gone, reading: again.reading }), ['r1 Living room: -', 'r2 Kitchen: -', 'r3 Bedroom 1: -', `${NEW} Study: -`], 'and the room it was taken out of stays away');
});

test('a room is found again whether the next reading makes the mistake a person mended, or makes it no more', () => {
  const at = (n: number, one: number[], two: number[]) => reading(n, [['Bedroom 1', 'bedroom', one], ['Bedroom 2', 'bedroom', two]]);
  let k = known({ reading: at(9, [3, 5, 6], [4]) });
  for (const p of [5, 6]) k = after(k, { do: 'move', photo: P(p), to: 'r2' });
  k = after(after(k, { do: 'sides', room: 'r1', sides: [G] }), { do: 'sides', room: 'r2', sides: [E] });
  for (const [one, two] of [[[3, 5, 6], [4]], [[3], [4, 5, 6]]] as const) {
    const now = { ...k, reading: at(30, [...one], [...two]) };
    assert.deepEqual([shown(now), by(now, 'r2').photos.length], [[`r1 Bedroom 1: ${G} hand`, `r2 Bedroom 2: ${E} hand`], 3]);
  }
});

test('a room that was added and taken back leaves no trace in what is found again', () => {
  const its = (undone: boolean): Known => {
    const k = after(known({ reading: reading(9, [['Living room', 'living', [1]], ['Terrace', 'terrace', [2]]]) }), { do: 'sides', room: 'r2', sides: [G] });
    if (!undone) return k;
    const l = structuredClone(layersOf(k.rows[0]!));
    l[0]!.were[NEW] = { is: ['terrace'], name: '', photos: [] };           // what stays beside the words when they are taken back (sun.ts backOf)
    return { ...k, rows: [{ ...k.rows[0]!, said: { ...k.rows[0]!.said!, layers: l } }] };
  };
  const next = reading(30, [['Living room', 'living', [1]], ['Terrace', 'terrace', [5]]]);
  assert.deepEqual(shown({ ...its(true), reading: next }), shown({ ...its(false), reading: next }));
  assert.equal(by({ ...its(false), reading: next }, 'r2').by, 'hand');
});

test('which building it is, is said by the newest row that says one; a side counts on the walls it was said on, and is never lost', () => {
  const own = after(TWO(), { do: 'sides', room: 'r1', sides: [G] }, { at: 90 }).rows[0]!, mine: Row = { ...own, building: '77' }, later: Row = { ...row({ kitchen: [ST] }), id: 'p_b', at: 150 };
  assert.equal(buildingOf([mine, later]), '77');
  assert.deepEqual(shown(TWO({ rows: [mine, later] })).slice(0, 2), [`r1 Living room: ${G} hand`, 'r2 Kitchen: -'], 'one that says no building takes none away');
  assert.equal(buildingOf([mine, { ...later, said: { at: 150, building: null, layers: [], five: {}, did: [] } }]), null, 'the register\'s, said later');
  const [a, b] = [saidOn(own.said!.layers, null), saidOn(saidOn(own.said!.layers, null), '77')];
  assert.deepEqual(a, b, 'the walls it was said on first stay');
  const on = (building: string | null) => by(TWO({ rows: [{ ...own, building, said: { ...own.said!, building, layers: a } }] }), 'r1').by;
  assert.deepEqual([on('77'), on(null)], [null, 'hand']);
});

test('of homes that were joined, the newest word of each room stands; sides on another building\'s walls do not count', () => {
  const own = after(TWO(), { do: 'sides', room: 'r1', sides: [G] }, { at: 90 }).rows[0]!, other: Row = { ...row({ living: [ST], kitchen: [ST] }), id: 'p_b', at: 50 };
  assert.deepEqual(shown(TWO({ rows: [other, own] })).slice(0, 2), [`r1 Living room: ${G} hand`, `r2 Kitchen: ${ST} hand`]);
  assert.deepEqual(shown(TWO({ rows: [{ ...other, building: '77' }, own] })).slice(0, 2), [`r1 Living room: ${ST} hand`, `r2 Kitchen: ${ST} hand`], 'the one building a person pointed out stands');
  assert.deepEqual(shown(TWO({ rows: [{ ...other, building: '77' }, { ...own, building: '78' }] })).slice(0, 2), [`r1 Living room: ${G} hand`, 'r2 Kitchen: -']);
});

test('a row the code of before wrote since: of the five, what differs from what stood beside the words is taken, and all else stands', () => {
  const k = after(after(TWO(), { do: 'sides', room: 'r3', sides: [G] }), { do: 'name', room: 'r1', name: 'Salon' }), its = k.rows[0]!;
  assert.deepEqual(its.five, { bedroom: [G] });
  const since: Row = { ...its, at: its.at + 50, who: 'bob', five: { bedroom: [G], living: [ST] } };
  assert.deepEqual(shown({ ...k, rows: [since] }), [`r1 Salon: ${ST} hand`, 'r2 Kitchen: -', `r3 Bedroom 1: ${G} hand`, 'r4 Bedroom 2: -']);
  assert.equal(by({ ...k, rows: [since] }, 'r1').who, 'bob');
  const next = after({ ...k, rows: [since] }, { do: 'sides', room: 'r4', sides: [E] });
  assert.deepEqual(shown(next), [`r1 Salon: ${ST} hand`, 'r2 Kitchen: -', `r3 Bedroom 1: ${G} hand`, `r4 Bedroom 2: ${E} hand`]);
  assert.equal(layersOf(next.rows[0]!).length, 3);
  const none = after(known(), { do: 'out', room: 'terrace' }), back: Row = { ...none.rows[0]!, at: 500, five: {} };
  assert.deepEqual([none.rows[0]!.five, standing({ ...none, rows: [back] }).rooms.some((r) => r.id === 'terrace')], [{ terrace: [] }, true], 'that there is none, taken back there: it is there again');
});

// ---------------------------------------------------------------- nothing a person said is lost, or comes up on another room

/** The home once each of these is said of it, one after the other. */
const say = (k: Known, ...touches: RoomTouch[]): Known => touches.reduce((q, t) => after(q, t, { at: Math.max(100, q.reading?.at ?? 0, ...q.rows.map((r) => r.at)) + 10 }), k);
const side = (room: string, ...sides: string[]): RoomTouch => ({ do: 'sides', room, sides });
/** As a person sees it, whatever ids its rooms have: "Bedroom 1: 124 hand". */
const seen = (k: Known): string[] => shown(k).map((s) => s.replace(/^\S+ /, '')).map((s) => (standing(k).rooms.some((r) => r.denied && s.startsWith(`${r.name}:`)) ? `${s} denied` : s));
const LIVING: Made1 = ['Living room', 'living', [1]], BEDS = () => reading(9, [LIVING, ['Bedroom 1', 'bedroom', [2]], ['Bedroom 2', 'bedroom', [3]]]);

test('two sides said of "bedroom" before its photos were read: one of the two confirmed, both stay where they were seen, whatever is read of the sides next', () => {
  const k = known({ reading: BEDS(), rows: [row({ bedroom: [G, ST] }, { at: 50 })] }), saw = [`Bedroom 1: ${G} hand`, `Bedroom 2: ${ST} hand`];
  assert.deepEqual(seen(k).slice(1), saw);
  const k2 = say(k, side('r2', G));
  assert.deepEqual(seen({ ...k2, read: read({ of: 9, rooms: { r2: [ST], r3: [G] }, notes: { r2: note([ST]), r3: note([G]) } }) }).slice(1), saw);
  assert.deepEqual(said(k2, side('r2', G)), { same: 'r2' }, 'and said again it is once');
});

test('the terrace was set before its photos were read: after any touch it is that terrace, whichever the next reading names first; and before one, the one read on that side', () => {
  const one = reading(9, [LIVING, ['Sun terrace', 'terrace', [2, 3]], ['Small terrace', 'terrace', [4]]]), two = reading(90, [LIVING, ['Small terrace', 'terrace', [4]], ['Sun terrace', 'terrace', [2, 3]]]);
  const k = known({ reading: one, rows: [row({ terrace: [G] }, { at: 50 })] }), its = (q: Known) => seen(q).slice(1).sort();
  assert.deepEqual(its(k), ['Small terrace: -', `Sun terrace: ${G} hand`]);
  assert.deepEqual(its({ ...say(k, side('r1', ST)), reading: two }), its(k));
  const looked = read({ of: 9, were: anchorsOf(one), rooms: { r2: [G], r3: [ST] }, notes: { r2: note([G]), r3: note([ST]) } });
  assert.deepEqual(its({ ...k, reading: two, read: looked }), its({ ...k, read: looked }));
});

test('a room\'s only photo was taken out of the ad: what was said of the room stays on it, once each of the others is found by its photos', () => {
  const k = say(known({ reading: BEDS() }), side('r3', G), { do: 'name', room: 'r3', name: 'Lisa' }), next = (...beds: Made1[]) => seen({ ...k, reading: reading(90, [LIVING, ...beds]) }).slice(1);
  assert.deepEqual(next(['Bedroom 1', 'bedroom', [2]], ['Bedroom 2', 'bedroom', []]), ['Bedroom 1: -', `Lisa: ${G} hand`]);
  assert.deepEqual(next(['Bedroom', 'bedroom', [2]], ['Guest room', 'bedroom', []]), ['Bedroom: -', `Lisa: ${G} hand`], 'whatever it is called, where no photo shows it');
  assert.deepEqual(next(['Bedroom 1', 'bedroom', [2]], ['Bedroom 3', 'bedroom', [7]]), ['Bedroom 1: -', 'Bedroom 3: -'], 'one that other photos show may be another');
  assert.deepEqual(next(['Bedroom 1', 'bedroom', [8]], ['Bedroom 2', 'bedroom', []]), ['Bedroom 1: -', 'Bedroom 2: -'], 'nor while another is not found either');
});

test('a photo moved to a room that had none: the next reading has it where the last one did, and there is still one such room', () => {
  for (const [first, id] of [[[['Living room', 'living', [1]], ['Kitchen', 'kitchen', [2]]], NEW], [[['Living room', 'living', [1]], ['Kitchen', 'kitchen', [2]], ['Terrace', 'terrace', []]], 'r3']] as Array<[Made1[], string]>) {
    const r = reading(9, first), k = say(known({ reading: r }), id === NEW ? { do: 'move', photo: P(2), to: 'new:terrace', id } : { do: 'move', photo: P(2), to: id }, side(id, G));
    assert.deepEqual(seen({ ...k, reading: { ...r, at: 90 } }), seen(k));
    assert.deepEqual(seen(k), ['Living room: -', 'Kitchen: -', `Terrace: ${G} hand`]);
  }
});

test('a side corrected or taken back on one reading does not come up again on another room in the next', () => {
  const one = say(known({ reading: reading(9, [LIVING, ['Bedroom', 'bedroom', [2]]]) }), side('r2', E), { do: 'name', room: 'r2', name: 'Lisa' }), two = { ...one, reading: reading(90, [LIVING, ['Bedroom', 'bedroom', [2, 3]]]) };
  const then = (k: Known) => seen({ ...k, reading: reading(900, [LIVING, ['Bedroom 1', 'bedroom', [3]], ['Bedroom 2', 'bedroom', [2]]]) }).slice(1);
  assert.ok(!then(say(two, side('r2', G))).some((s) => s.includes(`${E} hand`)), 'corrected');
  assert.ok(!then(say(two, side('r2'))).some((s) => s.includes('hand')), 'taken back');
  assert.ok(!then(say(two, { do: 'name', room: 'r2', name: 'Guest room' })).some((s) => s.startsWith('Lisa')), 'and so a name');
  assert.deepEqual(then(two), ['Bedroom 1: -', `Lisa: ${E} hand`], 'untouched, it is on the room it was said of');
});

test('that there is no garden, no kitchen or one bedroom fewer takes away no other room that it comes to stand on', () => {
  const ground = say(known({ shown: 0 }), side('terrace', G), { do: 'out', room: 'garden' });
  for (const photos of [[], ['b']]) assert.deepEqual(seen({ ...ground, reading: reading(90, [LIVING, ['Terrace', 'terrace', photos]]) }), ['Living room: -', `Terrace: ${G} hand`]);
  assert.deepEqual(seen({ ...known({ shown: 0, rows: [row({ garden: [], terrace: [G] })] }), reading: reading(90, [LIVING, ['Terrace', 'terrace', ['b']]]) }), ['Living room: -', `Terrace: ${G} hand`], 'and as the code of before wrote it');
  assert.deepEqual(seen({ ...say(known(), side('living', G), { do: 'out', room: 'kitchen' }), reading: reading(90, [['Living room and kitchen', ['living', 'kitchen'], []]]) }), [`Living room and kitchen: ${G} hand`]);
  assert.deepEqual(seen({ ...say(known({ reading: reading(9, [LIVING, ['Kitchen', 'kitchen', [2]]]) }), side('r1', G), { do: 'out', room: 'r2' }), reading: reading(90, [['Living room and kitchen', ['living', 'kitchen'], [1, 2]]]) }), [`Living room and kitchen: ${G} hand`]);
  for (const t of [{ do: 'out', room: 'r3' }, { do: 'is', room: 'r3', is: ['office'] }] as RoomTouch[])
    assert.ok(seen({ ...say(known({ reading: BEDS() }), side('r2', G), t), reading: null, state: 'soon' }).includes(`Bedroom: ${G} hand`), `${t.do}, and its reading is lost`);
  const none = say(known(), { do: 'out', room: 'terrace' }, { do: 'out', room: 'bedroom' });
  assert.deepEqual(seen({ ...none, reading: reading(90, [LIVING, ['Terrace', 'terrace', []], ['Bedroom 1', 'bedroom', ['b']]]) }), ['Living room: -', 'Bedroom 1: - denied'], 'of the room itself it stands, or is told');
});

test('of a kitchen that the next reading has in one open space with the living room: its use and its name are not said of the whole; the living room\'s name is', () => {
  const apart = reading(9, [LIVING, ['Kitchen', 'kitchen', [2]]]), open = reading(90, [['Living room and kitchen', ['living', 'kitchen'], [1, 2]]]), now = (...t: RoomTouch[]) => standing({ ...say(known({ reading: apart }), ...t), reading: open }).rooms.map((r) => `${r.name}: ${r.is.join('+')}`);
  assert.deepEqual(now({ do: 'is', room: 'r2', is: ['laundry'] }), ['Living room and kitchen: living+kitchen']);
  assert.deepEqual(now({ do: 'name', room: 'r2', name: 'Scullery' }), ['Living room and kitchen: living+kitchen']);
  assert.deepEqual(now({ do: 'name', room: 'r1', name: 'Salon' }), ['Salon: living+kitchen']);
});

test('a room a person made of a photo of the open space is a room of its own, however often the home is read just the same', () => {
  const r = (at: number) => reading(at, [['Living room and kitchen', ['living', 'kitchen'], [1, 2, 3]], ['Bedroom', 'bedroom', [4]]]), was = { read: read({ of: 9, were: anchorsOf(r(9)), rooms: { r1: [E] }, notes: { r1: note([E]) } }) };
  const k = say(known({ reading: r(9), ...was }), { do: 'move', photo: P(3), to: 'new:kitchen', id: NEW }, side(NEW, ST), { do: 'name', room: NEW, name: 'Scullery' });
  assert.deepEqual(seen(k).sort(), ['Bedroom: -', `Living room and kitchen: ${E} photos`, `Scullery: ${ST} hand`]);
  assert.deepEqual(seen({ ...k, reading: r(90) }).sort(), seen(k).sort());
});

test('a room a person made of a photo stands, also where the reading has that photo from another ad', () => {
  const k = say(known({ ads: ['a', 'b', 'c'].map((n) => `https://img.test/${n}.jpg`) }), { do: 'move', photo: 'https://img.test/c.jpg', to: 'new:bedroom', id: NEW }, { do: 'name', room: NEW, name: 'Lisa' }, side(NEW, G));
  const r = reading(90, [['Living room', 'living', ['a']], ['Bedroom', 'bedroom', ['b']]], [['c', 'unclear']], { c: { url: 'https://other.test/c-large.jpg' } });
  assert.deepEqual(seen({ ...k, reading: r }), ['Living room: -', 'Bedroom: -', `Lisa: ${G} hand`]);
});

test('that there is no terrace, said before its photo was seen, is over once it is put on a side: it stands from then on, with that photo or without', () => {
  const k = say({ ...say(known(), { do: 'out', room: 'terrace' }), reading: reading(90, [LIVING, ['Terrace', 'terrace', ['b']]]) }, side('r2', G)), want = ['Living room: -', `Terrace: ${G} hand`];
  assert.deepEqual(seen(k), want);
  assert.deepEqual(seen({ ...k, reading: reading(900, [LIVING, ['Terrace', 'terrace', []]]) }), want);
  assert.deepEqual(seen({ ...say(k, { do: 'out', room: 'r2' }), reading: reading(900, [LIVING, ['Terrace', 'terrace', []]]) }), ['Living room: -'], 'and taken out again, it is out');
});

test('a side said of "bedroom" on a home joined since goes to a bedroom that nobody set', () => {
  const k = say(known({ reading: BEDS() }), side('r2', G)), other: Row = { ...row({ bedroom: [ST] }), id: 'p_b', at: 500 };
  assert.deepEqual(seen({ ...k, rows: [...k.rows, other] }).slice(1), [`Bedroom 1: ${G} hand`, `Bedroom 2: ${ST} hand`]);
  assert.deepEqual(seen({ ...k, rows: [...k.rows, { ...other, five: { bedroom: [ST, G] } }] }).slice(1), [`Bedroom 1: ${G} hand`, `Bedroom 2: ${ST} hand`]);
});

test('a room that both a person and the next reader say is another kind is one room; of two that take as many photos, the one they fill more is the room; two rooms never have one name', () => {
  const store = say(known({ reading: BEDS() }), { do: 'is', room: 'r3', is: ['storage'] });
  assert.deepEqual(seen({ ...store, reading: reading(90, [LIVING, ['Bedroom', 'bedroom', [2]], ['Storage room', 'storage', [3]]]) }), ['Living room: -', 'Bedroom: -', 'Storage: -']);
  const four = say(known({ reading: reading(9, [LIVING, ['Bedroom 1', 'bedroom', [2, 4]], ['Bedroom 2', 'bedroom', [3]]]) }), side('r2', G), side('r3', ST));
  assert.deepEqual(seen({ ...four, reading: reading(90, [LIVING, ['Bedroom 1', 'bedroom', [3, 4]], ['Bedroom 2', 'bedroom', [2]]]) }).slice(1), [`Bedroom 1: ${ST} hand`, `Bedroom 2: ${G} hand`]);
  const names = seen({ ...say(known({ reading: BEDS() }), side('r3', G)), reading: reading(90, [LIVING, ['Bedroom 1', 'bedroom', [2]], ['Bedroom 2', 'bedroom', [7]]], [[3, 'unclear']]) });
  assert.deepEqual(names, ['Living room: -', 'Bedroom 1: -', 'Bedroom 2: -', `Bedroom 3: ${G} hand`]);
});

test('each thing that was said has its own time: of homes that are one, a touch on one of them brings back nothing older of it', () => {
  const at = (id: string, when: number, ...t: RoomTouch[]): Row => { let k = known({ home: id }); for (const [i, q] of t.entries()) k = after(k, q, { at: when + i }); return k.rows[0]!; };
  const a = at('p_a', 100, { do: 'name', room: 'bedroom', name: 'Lisa' }, { do: 'is', room: 'kitchen', is: ['kitchen', 'dining'] }, { do: 'out', room: 'terrace' }), b = at('p_b', 200, { do: 'name', room: 'bedroom', name: 'Guest room' }, { do: 'is', room: 'kitchen', is: ['office'] }, { do: 'sides', room: 'terrace', sides: [G] });
  const k = known({ rows: [a, b] }), what = (q: Known) => standing(q).rooms.map((r) => `${r.name} ${r.is.join('+')} ${r.sides.length}`).sort(), then = what(k);
  assert.deepEqual(then, ['Guest room bedroom 0', 'Living room living 0', 'Study office 0', 'Terrace terrace 1']);
  assert.deepEqual(what(after(k, side('living', ST), { at: 300 })), then.map((s) => (s.startsWith('Living') ? 'Living room living 1' : s)));
  const said_ = (r: Row, when: number, over: Partial<Row>, its: Said['when']): Row => ({ ...r, ...over, at: when, said: { ...r.said!, at: when, ...(over.building !== undefined ? { building: over.building } : {}), when: its } });
  const rows = [said_(b, 210, { floor: 3, building: null }, { floor: 205, building: 206 }), said_(a, 400, { floor: 2, building: '77' }, { floor: 101, building: 102 })];
  assert.deepEqual([floorSet(rows), buildingOf(rows)], [3, null]);
  assert.deepEqual([floorSet(rows.map((r) => ({ ...r, said: null }))), buildingOf(rows.map((r) => ({ ...r, said: null })))], [2, '77'], 'as the code of before wrote them, by their rows');
});

test('a side that is built against on the floor its home is on now can be taken back', () => {
  const k = { ...say(known({ sides: STEPPED, shown: 3 }), side('living', E)), shown: 1 };
  assert.equal(by(k, 'living').closed.length, 1);
  assert.equal(by(say(k, side('living')), 'living').closed.length, 0);
});

test('a flat on the ground with a bedroom below it: its living room is on the ground', () => {
  const k = known({ shown: 0, reading: reading(9, [['Living room', 'living', [1], { floor: 0 }], ['Bedroom', 'bedroom', [2], { floor: -1 }], ['Office', 'office', [3], { floor: 1 }]]) });
  assert.deepEqual(standing(k).rooms.map((r) => r.level), [0, 0, 1]);
});

test('for the code of before, one bedroom of two taken out is not "no bedroom", and a kitchen that is one with the living room is on its side', () => {
  assert.equal(say(known({ reading: BEDS() }), { do: 'out', room: 'r3' }).rows[0]!.five.bedroom, undefined);
  assert.deepEqual(say(known({ reading: BEDS() }), { do: 'out', room: 'r3' }, { do: 'out', room: 'r2' }).rows[0]!.five.bedroom, []);
  const r = reading(9, [LIVING, ['Kitchen', 'kitchen', [2]]]);
  assert.deepEqual(say(known({ reading: r }), { do: 'join', room: 'r2', into: 'r1' }, side('r1', G)).rows[0]!.five, { living: [G], kitchen: [G] });
});

test('a room keeps the side an earlier look gave it by a photo of the room beside it; not by one of its own that is another\'s now', () => {
  const one = reading(9, [['Kitchen', 'kitchen', [1]], ['Balcony', 'balcony', [2]]]), was = (photo: number, of: number | null = 9) => read({ of, were: of ? anchorsOf(one) : {}, rooms: { [of ? 'r2' : 'terrace']: [G] }, notes: { [of ? 'r2' : 'terrace']: note([G], { photos: [[photo, of ? P(photo) : `https://img.test/${photo}.jpg`]] }) } });
  assert.deepEqual(lookedBefore(was(1), { ...one, at: 90 }, S).get('r2')?.sides, [G]);
  assert.deepEqual(lookedBefore(was(2), { ...one, at: 90 }, S).get('r2')?.sides, [G]);
  assert.equal(lookedBefore(was(2), reading(90, [['Kitchen', 'kitchen', [1, 2]], ['Balcony', 'balcony', []]]), S).size, 0);
  assert.equal(lookedBefore(was(1), reading(90, [['Kitchen', 'kitchen', [3]], ['Balcony', 'balcony', [2]]], [[1, 'elsewhere']]), S).size, 0, 'nor by one of another home');
});

// ---------------------------------------------------------------- a touch on a page that is not of today

test('a touch made on the page of before the reading finds the room it meant, or says that it does not', () => {
  const seen = (was: Anchor, at = 0): Seen => ({ of: '', at, was }), k = TWO();
  assert.deepEqual(by(after(k, { do: 'sides', room: 'living', sides: [G] }, { seen: seen(anchor('living', 'Living room', [])) }), 'r1').sides, [GARDEN]);
  assert.deepEqual(said(k, { do: 'sides', room: 'bedroom', sides: [G] }, { seen: seen(anchor('bedroom', 'Bedroom', [])) }), { again: { why: 'gone', room: null } });
  const old: Seen = { of: 'p_a@3', at: 0, was: anchor('bedroom', 'Bedroom 1', [4]) };
  assert.deepEqual(by(after(k, { do: 'sides', room: 'r3', sides: [G] }, { seen: old }), 'r4').sides, [GARDEN], 'by its photo, not by its number');
  assert.deepEqual(said(k, { do: 'sides', room: 'r3', sides: [G] }, { seen: { of: 'p_a@3', at: 0 } }), { again: { why: 'gone', room: null } }, 'an id of another reading alone says nothing');
});

test('what somebody else said of that very room since the page was drawn is not overwritten; the same thing is no quarrel, and nor is one\'s own', () => {
  const k = after(TWO(), { do: 'sides', room: 'r1', sides: [ST] }, { who: 'bob', at: 500 }), seen = (at: number): Seen => ({ of: 'p_a@9', at });
  assert.deepEqual(said(k, { do: 'sides', room: 'r1', sides: [G] }, { seen: seen(400) }), { again: { why: 'other', room: 'r1' } });
  assert.ok('layers' in said(k, { do: 'sides', room: 'r1', sides: [G] }, { seen: seen(500) }));
  assert.ok('layers' in said(k, { do: 'sides', room: 'r1', sides: [G] }, { who: 'bob', seen: seen(400) }));
  assert.deepEqual(said(k, { do: 'sides', room: 'r1', sides: [ST] }, { seen: seen(400) }), { same: 'r1' });
  assert.ok('layers' in said(k, { do: 'sides', room: 'r2', sides: [G] }, { seen: seen(400) }), 'another room is another matter');
  assert.deepEqual(said(k, { do: 'out', room: 'r1' }, { seen: seen(400) }), { again: { why: 'other', room: 'r1' } }, 'nor taken out with it');
});

test('the touches of before go on, by the five kinds', () => {
  const k = TWO({ read: read({ of: 9, rooms: { r1: [ST], r4: [G] }, notes: { r1: note([ST]), r4: note([G]) }, left: {} }) });
  assert.deepEqual(touchOfBefore(k, { room: 'living', side: G, on: true }), { do: 'sides', room: 'r1', sides: [ST, G] });
  assert.deepEqual(touchOfBefore(k, { room: 'living', side: ST, on: false }), { do: 'end', room: 'r1', end: 'unseen' }, 'off its last side, where the photos have it: not there');
  assert.deepEqual(touchOfBefore(after(TWO(), { do: 'sides', room: 'r1', sides: [ST] }), { room: 'living', side: ST, on: false }), { do: 'sides', room: 'r1', sides: [] });
  assert.equal(touchOfBefore(k, { room: 'living', side: ST, on: true }), null);
  assert.deepEqual(touchOfBefore(k, { room: 'bedroom', side: E, on: true }), { do: 'sides', room: 'r3', sides: [E] }, 'an open bedroom before one that is placed');
  assert.equal(touchOfBefore(k, { room: 'kitchen', none: true }), null);
  assert.deepEqual(touchOfBefore(known(), { room: 'terrace', none: true }), { do: 'out', room: 'terrace' });
  const out = after(known(), { do: 'out', room: 'terrace' }), back = touchOfBefore(out, { room: 'terrace', none: false })!;
  assert.ok(standing(after(out, back)).rooms.some((r) => r.id === 'terrace'));
  const side = touchOfBefore(out, { room: 'terrace', side: G, on: true })!;
  assert.deepEqual(by(after(out, side), 'terrace').sides, [GARDEN], 'a side said of one that was taken out: there is one after all');
});

// ---------------------------------------------------------------- whatever comes

test('whatever is said, in whatever order, and read again in between: nothing breaks, what was said last of a room is what stands, and saying it twice is once', () => {
  let seed = 7;
  const any = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; }, pick = <T>(of: readonly T[]): T => of[any(of.length)]!;
  const kinds: Kind[] = ['living', 'kitchen', 'bedroom', 'bedroom', 'terrace', 'garden', 'office', 'hall', 'bathroom'];
  const some = (at: number): HomeReading => reading(at, Array.from({ length: 1 + any(8) }, (_, i): Made1 => { const is = pick(kinds), its = Array.from({ length: any(4) }, () => 0).map(() => `${any(30)}`); return [`${is} ${i}`, any(5) ? is : [is, pick(kinds)].filter((q, j, all) => all.indexOf(q) === j), [...new Set(its)], its.length ? {} : { from: 'plan' }]; }));
  const one = (r: HomeReading): HomeReading => { const seen = new Set<string>(); return { ...r, photos: r.photos.filter((p) => !seen.has(p.print) && seen.add(p.print)) }; };
  for (let run = 0; run < 150; run++) {
    let k = known({ house: any(2) === 0, sides: pick([S, STEPPED]), shown: any(4), reading: any(3) ? one(some(9)) : null });
    for (let i = 0; i < 12; i++) {
      if (!any(5)) k = { ...k, reading: any(6) ? one(some(20 + i * 10)) : null };
      const s = standing(k), ids = s.rooms.map((r) => r.id);
      assert.equal(new Set(ids).size, ids.length);
      for (const p of s.photos) assert.ok(ids.includes(p.in) || !/^[rh]\w*\d/.test(p.in), `${p.in} is a room`);
      assert.equal(s.rooms.reduce((n, r) => n + r.photos.length, 0), s.photos.filter((p) => ids.includes(p.in)).length);
      assert.ok(s.rooms.every((r) => r.name.length > 0 && r.sides.every((n) => r.can.includes(n))));
      if (!ids.length) { k = after(k, { do: 'add', is: ['living'], id: `h${String(run * 100 + i).padStart(8, '0')}` }); continue; }
      const r = pick(s.rooms), other = pick(s.rooms), to = pick(r.can.length ? r.can : [0]);
      const t = pick<RoomTouch>([{ do: 'sides', room: r.id, sides: r.can.length ? [keyOf(k.sides[to]!)] : [] }, { do: 'end', room: r.id, end: 'none' }, { do: 'name', room: r.id, name: `N${i}` }, { do: 'is', room: r.id, is: [pick(kinds)] },
        { do: 'join', room: r.id, into: other.id }, { do: 'out', room: r.id }, { do: 'add', is: [pick(kinds)], id: `h${String(run * 100 + i).padStart(8, '0')}` }, { do: 'move', photo: s.photos.length ? pick(s.photos).print ?? pick(s.photos).url : 'x', to: r.id }]);
      const made = said(k, t, { at: 1000 + run * 100 + i });
      if (!('layers' in made)) continue;
      k = written(k, made.layers, 'ann', 1000 + run * 100 + i);
      const now = standing(k), twice = said(k, t, { at: 5000 });
      assert.ok('same' in twice || ('again' in twice && t.do === 'out') || t.do === 'join', `${JSON.stringify(t)} twice: ${JSON.stringify(twice).slice(0, 200)}`);
      if (t.do === 'sides' && t.sides.length) assert.deepEqual(now.rooms.find((q) => q.id === t.room)?.sides, [to]);
      if (t.do === 'name') assert.equal(now.rooms.find((q) => q.id === t.room)?.name, t.name);
      if (t.do === 'move') assert.equal(now.photos.find((p) => (p.print ?? p.url) === t.photo)?.in, t.to);
      if (t.do === 'out') assert.ok(!now.rooms.some((q) => q.id === t.room));
    }
  }
});
