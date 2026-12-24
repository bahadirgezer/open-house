// What a person says of a home's own rooms, as it is kept: a touch on the page of rooms, taken back, met by another person's, by the next reading of the home, by
// the code of before and by a join. On real SQL, with the home of lib/sun-fixture.ts. The rules by themselves are lib/rooms.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { post, postAsIs, seedPerson, testDb } from './lib/testdb.ts';
import type { Known, RoomTouch, Seen } from './lib/rooms.ts';
import { keyOf, saveTouch, sunOf, worthOf, type Sun, type Touch } from './lib/sun.ts';
import { FX, GARDEN, HOME, KEY, printOf, rowOf, seedHome, SIDE, sidesRead, STREET } from './lib/sun-fixture.ts';
import { OWNER } from './people.ts';

const NOW = Date.now(), OF = NOW - 100_000;
const side = (n: number) => keyOf(FX.row.sides[n]!);
type Env = Parameters<typeof sunOf>[0];

/** The home, read, with its rooms put on its sides (sidesRead), and a second person. `p_h`: a flat beside it, as nobody has read it. */
async function made() {
  const m = testDb();
  assert.equal((await post(m.env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 })).status, 200);
  for (const [id, box] of [['p_g', '101'], ['p_h', '102']] as const) {
    m.raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, status, address_key, first_seen, last_seen) VALUES (?, '2800', 'Voorbeeldstraat', '12', ?, 'apartment', 'for_sale', ?, 1, ?)`).run(id, box, `2800|voorbeeldstraat|12|${box}`, NOW);
    m.raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, 'https://x.test', ?, 'h', 'h', 1, 1)`)
      .run(`site-a:${id}`, id, id, JSON.stringify({ photos: [1, 2, 3, 4, 5, 6, 7].map((n) => `https://img.test/1/${n}.jpg`) }));
  }
  seedPerson(m.raw, { id: 'u_ada0000000', email: 'ada@example.com', name: 'Ada' });
  const call = async (path: string, more: object) => { const r = await postAsIs(m.env, `/api/${path}`, { contract: 2, run: 'r_1', ...more }); assert.equal(r.status, 200, await r.clone().text()); };
  const its = { ...m, env: m.env as Env, post: (path: string, row: object) => call(path, { rows: [row] }), rescore: () => call('sun', { rows: [], rescore: true }) };
  for (const id of ['p_g', 'p_h']) await its.post('sun', { ...rowOf(NOW - 200_000), property_id: id, address_key: id === 'p_g' ? KEY : '2800|voorbeeldstraat|12|102' });
  seedHome(m.raw, 'p_g', OF);
  await its.post('rooms', sidesRead(NOW - 90_000, OF));
  return its;
}
const sun = async (env: Env, id = 'p_g') => (await sunOf(env, id, null))!;
const touch = async (env: Env, t: Touch | RoomTouch, at: number, who = OWNER, seen: Seen | null = null) => (await saveTouch(env, 'p_g', who, t, at, seen))!;
const undo = async (env: Env, at: number) => touch(env, { undo: (await sun(env)).set?.at ?? 0 }, at);
const rooms = (s: Sun) => Object.fromEntries(s.standing.rooms.map((r) => [r.id, r]));
const kept = (raw: any, id = 'p_g') => raw.prepare(`SELECT score, say, dots, scored FROM sun WHERE property_id = ?`).get(id) as { score: number | null; scored: string };
/** What stands, without when it was said. */
const stands = (s: Sun) => ({ rooms: s.standing.rooms.map(({ at: _, ...r }) => r), photos: s.standing.photos, floor: s.floor, why: s.why });
/** The lists say what the page says, and nothing is left for a run to score again. */
async function agree(m: Awaited<ReturnType<typeof made>>, what: string) {
  const s = await sun(m.env), now = kept(m.raw);
  assert.equal(now.score, s.sides.length ? worthOf(s.standing.rooms, s).score : null, what);
  const r = await (await postAsIs(m.env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true })).json();
  assert.deepEqual([r, kept(m.raw)], [{ ok: true, stored: 0, next: null }, now], `${what}: scored as a run would`);
}

test('a room of the home is put on another side, and the score follows; Undo has it back where its photos show it', async () => {
  const m = await made(), first = await sun(m.env), before = kept(m.raw);
  const got = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW), its = rooms(got.sun).r1!;
  assert.deepEqual([its.sides, its.by, its.who, its.suggested, got.room, got.again, got.sun.last], [[STREET], 'hand', OWNER, [GARDEN], 'r1', null, { words: 'living room and kitchen', room: 'r1', who: OWNER }]);
  assert.notEqual(kept(m.raw).score, before.score);
  await agree(m, 'after a touch');
  // The five rooms beside it, for the code of before.
  assert.deepEqual(JSON.parse(got.sun.set!.rooms), { living: [side(STREET)], kitchen: [side(STREET)] });
  const back = await undo(m.env, NOW + 1);
  assert.deepEqual([stands(back.sun), back.sun.last, back.room], [stands(first), null, 'r1']);
  assert.equal(kept(m.raw).score, before.score);
  assert.equal(m.raw.prepare(`SELECT COUNT(*) AS n FROM sun_set`).get()!.n, 0, 'nothing is set');
  assert.deepEqual((await touch(m.env, { undo: 1 }, NOW + 2)).sun.set, null, 'and there is nothing more to take back');
});

test('a touch that cannot be is refused with its reason, and one that says what stands already changes nothing', async () => {
  const m = await made();
  const no = async (t: RoomTouch, words: RegExp) => assert.rejects(() => touch(m.env, t, NOW), (e: any) => e.status === 400 && words.test(e.message));
  await no({ do: 'sides', room: 'r4', sides: [side(GARDEN)] }, /asked no side/);
  await no({ do: 'sides', room: 'r1', sides: ['225'] }, /no such side/);
  await no({ do: 'name', room: 'r1', name: ' ' }, /1 to 60/);
  await touch(m.env, { do: 'name', room: 'r2', name: 'Lisa' }, NOW);
  const at = (await sun(m.env)).set!.at, same = await touch(m.env, { do: 'name', room: 'r2', name: 'Lisa' }, NOW + 5);
  assert.deepEqual([same.sun.set!.at, same.room, rooms(same.sun).r2!.name], [at, 'r2', 'Lisa'], 'sent twice over a bad line');
  assert.equal((await touch(m.env, { do: 'sides', room: 'r7', sides: [side(GARDEN)] }, NOW + 6)).again!.why, 'gone');
});

test('two people: the later word on a room is not written over by a touch made on a page from before it, and says so; another room is no matter', async () => {
  const m = await made(), page = { of: `p_g@${OF}`, at: 0 };
  await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW, 'u_ada0000000');
  const at = (await sun(m.env)).set!.at, late = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(SIDE)] }, NOW + 1, OWNER, page);
  assert.deepEqual([late.again, rooms(late.sun).r1!.who, late.sun.set!.at], [{ why: 'other', room: 'r1' }, 'u_ada0000000', at], 'nothing is written');
  const other = await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW + 2, OWNER, page);
  assert.deepEqual([other.again, rooms(other.sun).r1!.who, rooms(other.sun).r2!.who], [null, 'u_ada0000000', OWNER]);
  const seen = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(SIDE)] }, NOW + 3, OWNER, { ...page, at: other.sun.set!.at });
  assert.deepEqual([seen.again, rooms(seen.sun).r1!.sides], [null, [SIDE]], 'on the page that shows it, it can');
  assert.deepEqual([rooms((await undo(m.env, NOW + 4)).sun).r1!.sides, rooms(await sun(m.env)).r1!.who], [[STREET], 'u_ada0000000'], 'and taken back it is hers again');
  await agree(m, 'two people');
});

/** The home read again: its photos in another order, with one more, and the bedrooms the other way round. */
const NEXT = (() => {
  const to: Record<string, string> = { r1: 'r2', r2: 'r4', r3: 'r3', r4: 'r1', r5: 'r5' }, one = (id: string) => HOME.rooms.find((r) => r.id === id)!;
  const photos = [6, 4, 3, 2, 1, 5].map((n, i) => { const p = HOME.photos[n - 1]!; return { ...p, n: i + 1, in: to[p.in] ?? p.in }; });
  return { ...HOME, rooms: [{ ...one('r4'), id: 'r1' }, { ...one('r1'), id: 'r2', name: 'Living room with open kitchen' }, { ...one('r3'), id: 'r3', name: 'Bedroom 1', from: 'photos' }, { ...one('r2'), id: 'r4', name: 'Bedroom 2' }, one('r5')],
    photos: [...photos, { ...HOME.photos[2]!, n: 7, print: printOf(7), url: 'https://img.test/1/7.jpg', in: 'r3' }], flags: [], all: 7 };
})();

test('the home is read again: what a person said goes with its rooms and photos, and so does a touch made on the page of before', async () => {
  const m = await made();
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW);
  await touch(m.env, { do: 'name', room: 'r2', name: 'Lisa' }, NOW + 1);
  await touch(m.env, { do: 'move', photo: printOf(2), to: 'r2' }, NOW + 2);
  seedHome(m.raw, 'p_g', NOW + 10, NEXT);
  const s = await sun(m.env);
  assert.deepEqual(s.standing.rooms.map((r) => [r.id, r.name, r.sides, r.by, r.photos]), [['r2', 'Living room with open kitchen', [GARDEN], 'photos', [5]], ['r5', 'Terrace', [GARDEN], 'photos', [6]], ['r3', 'Bedroom 1', [], null, [7]], ['r4', 'Lisa', [SIDE], 'hand', [3, 4]], ['r1', 'Bathroom', [], null, [2]]]);
  // A phone that still shows the page of before: "r1" was the living room there, and is the bathroom now.
  const was = { is: ['living', 'kitchen'] as const, name: 'Living room and kitchen', photos: [printOf(1)] };
  const late = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW + 20, OWNER, { of: `p_g@${OF}`, at: s.set!.at, was: { ...was, is: [...was.is] } });
  assert.deepEqual([late.room, rooms(late.sun).r2!.sides, rooms(late.sun).r1!.sides], ['r2', [STREET], []]);
  await m.rescore();
  await agree(m, 'after another reading');
});

test('the code of before is put back for a while: what it wrote stands, of the rooms it changed, and nothing else is lost', async () => {
  const m = await made();
  await touch(m.env, { do: 'name', room: 'r2', name: 'Lisa' }, NOW);
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW + 1);
  // It knows `rooms`, `undo` and `at` alone: it puts the living room on the street, and keeps what stood before.
  const row = m.raw.prepare(`SELECT * FROM sun_set WHERE property_id = 'p_g'`).get() as Record<string, string>, five = JSON.parse(row.rooms!);
  assert.deepEqual(five, { bedroom: [side(SIDE)] });
  const states = [...JSON.parse(row.undo!), { building: null, floor: null, rooms: five }];
  m.raw.prepare(`UPDATE sun_set SET at = ?, rooms = ?, undo = ? WHERE property_id = 'p_g'`).run(NOW + 50, JSON.stringify({ ...five, living: [side(STREET)] }), JSON.stringify(states));
  const s = await sun(m.env), its = rooms(s);
  assert.deepEqual([its.r1!.sides, its.r1!.by, its.r2!.sides, its.r2!.name, s.last!.words], [[STREET], 'hand', [SIDE], 'Lisa', 'side of a room'], 'what the row does not say itself is said by what differs');
  const back = await undo(m.env, NOW + 60);
  assert.deepEqual([rooms(back.sun).r1!.by, rooms(back.sun).r2!.sides, rooms(back.sun).r2!.name], ['photos', [SIDE], 'Lisa'], 'its touch is taken back, and those before it stand');
  const twice = await undo(m.env, NOW + 61);
  assert.deepEqual([rooms(twice.sun).r2!.by, rooms(twice.sun).r2!.name], ['photos', 'Lisa']);
  await agree(m, 'after the code of before');
  // A room that somebody took out here and put on a side there is one the home has.
  await touch(m.env, { do: 'out', room: 'r5' }, NOW + 70);
  assert.equal(rooms(await sun(m.env)).r5, undefined);
  m.raw.prepare(`UPDATE sun_set SET at = ?, rooms = json_set(rooms, '$.terrace', json(?)) WHERE property_id = 'p_g'`).run(NOW + 80, JSON.stringify([side(GARDEN)]));
  assert.deepEqual([rooms(await sun(m.env)).r5!.sides, rooms(await sun(m.env)).r5!.by], [[GARDEN], 'hand']);
});

test('another building pointed out: its rooms are asked a side anew, their names stay, and Undo has both back', async () => {
  const m = await made();
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW);
  await touch(m.env, { do: 'name', room: 'r2', name: 'Lisa' }, NOW + 1);
  const before = await sun(m.env);
  await touch(m.env, { building: '7000013' }, NOW + 2);
  await m.post('sun', { ...rowOf(NOW), asked: '7000013', building: '7000013' });
  assert.deepEqual([rooms(await sun(m.env)).r2!.sides, rooms(await sun(m.env)).r2!.name, kept(m.raw).score], [[], 'Lisa', null]);
  await agree(m, 'another building');
  await undo(m.env, NOW + 3);
  await m.post('sun', rowOf(NOW + 1));
  assert.deepEqual(stands(await sun(m.env)), stands(before));
  await agree(m, 'its own again');
});

test('joined with a flat nobody has read: of each room the later word stands, by the kind of room, and apart again each has its own', async () => {
  const m = await made();
  await saveTouch(m.env, 'p_h', 'u_ada0000000', { do: 'sides', room: 'bedroom', sides: [side(SIDE)] }, NOW);
  await saveTouch(m.env, 'p_h', 'u_ada0000000', { do: 'sides', room: 'terrace', sides: [side(GARDEN)] }, NOW + 1);
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(GARDEN)] }, NOW + 2);
  m.raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`);
  const its = rooms(await sun(m.env));
  assert.deepEqual([its.r2!.sides, its.r2!.who, its.r5!.sides, its.r5!.who], [[GARDEN], OWNER, [GARDEN], 'u_ada0000000']);
  await touch(m.env, { do: 'sides', room: 'r5', sides: [side(STREET)] }, NOW + 3);
  await m.rescore();
  await agree(m, 'joined');
  m.raw.exec(`UPDATE properties SET merged_into = NULL WHERE id = 'p_h'`);
  assert.deepEqual([rooms(await sun(m.env)).r5!.sides, (await sun(m.env, 'p_h')).standing.rooms.map((r) => [r.id, r.sides])], [[STREET], [['living', []], ['kitchen', []], ['terrace', [GARDEN]], ['bedroom', [SIDE]]]]);
});

test('joined homes: the newest row that says a building or a floor says it, however many newer ones say neither; and a side counts on the walls it was said on', async () => {
  const m = await made(), ADA = 'u_ada0000000', of = async () => { const s = await sun(m.env), its = rooms(s); return [s.set?.building ?? null, s.floor?.floor ?? null, its.r1!.by, its.r2!.sides, its.r5!.sides]; };
  await touch(m.env, { building: '7000013' }, NOW);
  await m.post('sun', { ...rowOf(NOW), asked: '7000013', building: '7000013' });
  await touch(m.env, { floor: 3 }, NOW + 1);
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(GARDEN)] }, NOW + 2);
  // Of the other flat somebody says later where its terrace is, on the walls the register gives it.
  await saveTouch(m.env, 'p_h', ADA, { do: 'sides', room: 'terrace', sides: [side(GARDEN)] }, NOW + 10);
  const alone = await of();
  assert.deepEqual(alone, ['7000013', 3, null, [GARDEN], []]);
  m.raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`);
  await m.rescore();
  assert.deepEqual(await of(), alone, 'the later word says no building and no floor: those stand, and its side is of other walls');
  await agree(m, 'joined');
  // The next touch copies nothing away: what was said on the other walls is still there when the register's building is.
  await touch(m.env, { do: 'sides', room: 'r5', sides: [side(STREET)] }, NOW + 20);
  assert.deepEqual(await of(), ['7000013', 3, null, [GARDEN], [STREET]]);
  await touch(m.env, { building: null }, NOW + 30);
  await m.post('sun', rowOf(NOW + 1));
  assert.deepEqual(await of(), [null, 3, 'photos', [STREET], [GARDEN]], 'the register again: the sides said on its walls count, and those said on the others do not');
  await agree(m, 'the register again');
  // Said by the older row, "the register's" stands over a building the other said before, and gives way to one it says later.
  await saveTouch(m.env, 'p_h', ADA, { do: 'name', room: 'bedroom', name: 'Back' }, NOW + 40);
  assert.equal((await of())[0], null);
  m.raw.exec(`UPDATE properties SET merged_into = NULL WHERE id = 'p_h'`);
  await saveTouch(m.env, 'p_h', ADA, { building: '7000013' }, NOW + 50);
  m.raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`);
  await m.post('sun', { ...rowOf(NOW + 2), asked: '7000013', building: '7000013' });
  assert.deepEqual(await of(), ['7000013', 3, null, [GARDEN], [STREET]], 'and those said on them before count again');
  await agree(m, 'the other building again');
});

test('joined homes: a touch on the older one brings back nothing older it said: the floor, the building and the name said last stand, for the lists as for the page', async () => {
  const both = async (first: Touch | RoomTouch, last: Touch | RoomTouch, what: (s: Sun) => unknown, want: unknown) => {
    const m = await made();
    await saveTouch(m.env, 'p_g', OWNER, first, NOW); await saveTouch(m.env, 'p_h', OWNER, last, NOW + 1);
    m.raw.prepare(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`).run();
    assert.deepEqual(what(await sun(m.env)), want, 'joined');
    assert.equal((await touch(m.env, { do: 'name', room: 'r1', name: 'Salon' }, NOW + 2)).again, null);
    assert.deepEqual(what(await sun(m.env)), want, 'and touched');
    await agree(m, 'touched');
    await undo(m.env, NOW + 3);
    assert.deepEqual(what(await sun(m.env)), want, 'and that taken back');
    await agree(m, 'taken back');
  };
  await both({ floor: 2 }, { floor: 3 }, (s) => s.floor.floor, 3);
  await both({ building: '7005381' }, { building: '7000013' }, (s) => s.set?.building ?? null, '7000013');
  await both({ do: 'name', room: 'r2', name: 'Lisa' }, { do: 'name', room: 'bedroom', name: 'Guest room' }, (s) => s.standing.rooms.map((r) => r.name).filter((n) => n === 'Lisa' || n === 'Guest room'), ['Guest room']);
});

test('what is said of a home while it is one with another is on the building and the floor of both, and apart again each has what was said of it alone', async () => {
  const m = await made(), ADA = 'u_ada0000000', of = async (id: string) => { const s = await sun(m.env, id); return [s.set?.building ?? null, s.floor?.floor ?? null, Object.fromEntries(s.standing.rooms.flatMap((r) => (r.by === 'hand' ? [[r.id, r.sides]] : [])))]; };
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW);
  const its = await of('p_g');
  await saveTouch(m.env, 'p_h', ADA, { building: '7000013' }, NOW + 1);
  await saveTouch(m.env, 'p_h', ADA, { floor: 3 }, NOW + 2);
  const theirs = await of('p_h');
  m.raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`);
  await m.post('sun', { ...rowOf(NOW), asked: '7000013', building: '7000013' });
  await touch(m.env, { do: 'sides', room: 'r5', sides: [side(STREET)] }, NOW + 10);
  assert.deepEqual(await of('p_g'), ['7000013', 3, { r5: [STREET] }]);
  await agree(m, 'joined');
  m.raw.exec(`UPDATE properties SET merged_into = NULL WHERE id = 'p_h'`);
  await m.post('sun', rowOf(NOW + 1));
  assert.deepEqual([await of('p_g'), await of('p_h')], [its, theirs]);
  await agree(m, 'apart');
});

test('a building pointed out and taken back, twice over: Undo leaves what there was, also that nobody had said which it is', async () => {
  const m = await made(), word = () => JSON.parse((m.raw.prepare(`SELECT word FROM sun_set WHERE property_id = 'p_g'`).get() as { word: string }).word) as { building?: string | null };
  await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW);
  assert.ok(!('building' in word()), 'nobody said which building it is');
  await touch(m.env, { building: '7000013' }, NOW + 1);
  await touch(m.env, { building: null }, NOW + 2);
  assert.deepEqual([word().building, rooms(await sun(m.env)).r2!.sides], [null, [SIDE]], 'the register, after all: and its sides are back');
  await undo(m.env, NOW + 3);
  assert.equal(word().building, '7000013');
  await undo(m.env, NOW + 4);
  assert.deepEqual(['building' in word(), rooms(await sun(m.env)).r2!.sides], [false, [SIDE]]);
  await agree(m, 'taken back twice');
});

test('Undo to nothing said is one write: whoever opens the map meanwhile sees what was or what is, and a write that fails leaves all as it was', async () => {
  const m = await made(), first = kept(m.raw).score;
  await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW);
  const said = kept(m.raw).score, at = (await sun(m.env)).set!.at;
  let writes = 0;
  m.between(/^UPDATE sun SET score/, async () => { writes++; throw new Error('D1_ERROR: Network connection lost'); });
  await assert.rejects(() => touch(m.env, { undo: at }, NOW + 1));
  assert.deepEqual([writes, kept(m.raw).score, (await sun(m.env)).set?.at], [1, said, at]);
  await undo(m.env, NOW + 2);
  assert.deepEqual([kept(m.raw).score, (await sun(m.env)).set], [first, null]);
  await agree(m, 'nothing said');
});

test('two people in one moment: every touch can be taken back, one by one', async () => {
  const m = await made(), names = async () => rooms(await sun(m.env)).r2!.name;
  await touch(m.env, { do: 'name', room: 'r2', name: 'Blue' }, NOW);
  // The home and what can be taken back are two questions: Ada's touch falls between them.
  m.between(/^SELECT s\.\*, p\.type/, async () => { await touch(m.env, { do: 'name', room: 'r2', name: 'Green' }, NOW + 1, 'u_ada0000000'); });
  await touch(m.env, { do: 'name', room: 'r2', name: 'Red' }, NOW + 2);
  const said = [await names()];
  for (let n = 0; n < 3; n++) { await undo(m.env, NOW + 10 + n); said.push(await names()); }
  assert.deepEqual(said, ['Red', 'Green', 'Blue', 'Bedroom 1']);
});

test('every touch sent twice, for its answer was lost, is one touch and no refusal', async () => {
  const m = await made(), page = { of: `p_g@${OF}`, at: 0 };
  const twice: RoomTouch[] = [{ do: 'sides', room: 'r2', sides: [side(SIDE)] }, { do: 'end', room: 'r1', end: 'none' }, { do: 'name', room: 'r2', name: 'Lisa' }, { do: 'is', room: 'r2', is: ['office'] }, { do: 'add', is: ['terrace'], id: 'habcd1234' },
    { do: 'move', photo: printOf(2), to: 'new:bedroom', id: 'habcd5678' }, { do: 'join', room: 'r2', into: 'r3' }, { do: 'out', room: 'r5' }];
  for (const [n, t] of twice.entries()) {
    const one = await touch(m.env, t, NOW + n * 10, OWNER, page), two = await touch(m.env, t, NOW + n * 10 + 1, OWNER, page);
    assert.deepEqual([one.again, two.again, two.sun.set!.at], [null, null, one.sun.set!.at], JSON.stringify(t));
  }
});

test('whatever is said, in whatever order, and read again in between: the lists say what the page says, and Undo leaves what there would have been without the touch', async () => {
  let seed = 7;
  const pick = <T>(of: readonly T[]): T => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return of[(seed >>> 8) % of.length]!; };
  const randomTouch = (k: Known, s: Sun, n: number): Touch | RoomTouch => {
    const r = pick(s.standing.rooms), other = pick(s.standing.rooms), asked = s.standing.rooms.filter((q) => q.can.length && ['living', 'bedroom', 'terrace', 'kitchen'].some((x) => q.is.includes(x as never))), a = asked.length ? pick(asked) : r, on = [side(pick([SIDE, GARDEN, STREET]))];
    return pick<() => Touch | RoomTouch>([
      () => ({ do: 'sides', room: a.id, sides: on }), () => ({ do: 'sides', room: a.id, sides: [...new Set([...on, side(GARDEN)])] }), () => ({ do: 'sides', room: a.id, sides: [] }), () => ({ do: 'end', room: a.id, end: pick(['none', 'unseen'] as const) }),
      () => ({ do: 'name', room: r.id, name: pick(['Lisa', 'Study', 'Blue room']) }), () => ({ do: 'is', room: r.id, is: [pick(['bedroom', 'office', 'living'] as const)] }), () => ({ do: 'join', room: r.id, into: other.id }), () => ({ do: 'out', room: r.id }),
      () => ({ do: 'add', is: [pick(['bedroom', 'terrace'] as const)], id: `habcdef${10 + (n % 80)}` }), () => ({ do: 'move', photo: pick(k.reading!.photos).print, to: pick([r.id, 'front', 'unclear', 'new:bedroom']), id: `hmoved${100 + (n % 800)}` }),
      () => ({ floor: pick([1, 2, 3]) }), () => ({ room: pick(['living', 'terrace', 'bedroom'] as const), side: on[0]!, on: pick([true, false]) }),
    ])();
  };
  let taken = 0, kept_ = 0;
  for (let round = 0; round < 14; round++) {
    // Two of the same home: of the second, every other touch is never made. In the first it is made and taken back, now and then after the home was read again.
    const [m, other] = [await made(), await made()];
    let at = NOW;
    const say = async (w: typeof m, t: Touch | RoomTouch) => touch(w.env, t, at).catch((e: any) => { assert.equal(e.status, 400, String(e)); return null; });
    for (let n = 0; n < 8; n++) {
      const before = await sun(m.env), t = randomTouch(before.known, before, round * 8 + n), what = `${round}.${n} ${JSON.stringify(t)}`;
      at += 10;
      const got = await say(m, t);
      if (got) assert.equal(got.again, null, what);
      await agree(m, what);
      if (n % 2 === 0) { await say(other, t); kept_ += Number(!!got); continue; }
      if (pick([true, false])) for (const w of [m, other]) { seedHome(w.raw, 'p_g', at + 5, before.known.reading!.all === 7 ? HOME : NEXT); await w.rescore(); }
      if (got && got.sun.set?.at !== before.set?.at) { at += 10; await undo(m.env, at); taken++; }
      assert.deepEqual(stands(await sun(m.env)), stands(await sun(other.env)), `${what}, taken back`);
      await agree(m, `${what}, taken back`);
    }
  }
  assert.ok(taken > 30 && kept_ > 30, `${taken} taken back, ${kept_} kept`);
});

/** A touch as a phone sends it that had no net for `age` ms: made on a page that knew what was said up to `at`; `mine`: what its own queue brought meanwhile. */
const late = (s: Sun, age: number, more: Partial<Seen> = {}): Seen => ({ of: s.known.reading ? `p_g@${s.known.reading.at}` : '', at: 0, age, ...more });
const MIN = 60_000;

test('a touch that waited on a phone does not write over what was said of the same thing after it, by the same person too', async () => {
  const m = await made(), first = await sun(m.env), phone = late(first, 5 * MIN);
  const laptop = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW - MIN), at = laptop.kept!;
  const old = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(SIDE)] }, NOW, OWNER, phone);
  assert.deepEqual([old.again, old.kept, rooms(old.sun).r1!.sides, old.sun.set!.at], [{ why: 'later', room: 'r1', at }, null, [STREET], at], 'east at a minute ago stands over north at five');
  assert.deepEqual((await touch(m.env, { do: 'end', room: 'r1', end: 'unseen' }, NOW, OWNER, phone)).again!.why, 'later');
  // What the page had on it when it was said, what came out of the same queue, and another room are no quarrel.
  for (const [n, seen] of [{ ...phone, at }, { ...phone, mine: [at] }].entries()) {
    const got = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(SIDE)] }, NOW + n, OWNER, seen);
    assert.deepEqual([got.again, rooms(got.sun).r1!.sides], [null, [SIDE]]);
    await undo(m.env, NOW + n);
  }
  assert.equal((await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW, OWNER, phone)).again, null);
  assert.equal((await touch(m.env, { do: 'sides', room: 'r1', sides: [side(SIDE)] }, NOW, OWNER, late(first, MIN / 2))).again, null, 'said half a minute ago it is the later one');
});

test('when a touch was said stays with it: the next one that comes late is held to that, not to when it arrived', async () => {
  const m = await made(), first = await sun(m.env);
  await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW, OWNER, late(first, 10 * MIN));       // a tablet, back after ten minutes
  const phone = await touch(m.env, { do: 'sides', room: 'r1', sides: [side(SIDE)] }, NOW + 5, OWNER, late(first, 5 * MIN));
  assert.deepEqual([phone.again, rooms(phone.sun).r1!.sides], [null, [SIDE]], 'five minutes ago is after ten');
  assert.equal((await touch(m.env, { do: 'sides', room: 'r1', sides: [side(STREET)] }, NOW + 9, OWNER, late(first, 7 * MIN))).again!.why, 'later');
  // A clock that is wrong: never in the future, and at most thirty days back.
  assert.equal((await touch(m.env, { do: 'name', room: 'r1', name: 'Woonkamer' }, NOW + 10, OWNER, late(first, -9e9))).again, null);
  assert.equal((await touch(m.env, { do: 'name', room: 'r2', name: 'Lisa' }, NOW + 11, OWNER, late(first, 9e12))).again, null, 'nothing was said of that since');
});

test('so it is with a name, a use, a room taken out or joined, a photo, the floor and the building; and never with an Undo', async () => {
  const m = await made(), first = await sun(m.env), phone = late(first, 5 * MIN), print = first.known.reading!.photos[2]!.print;
  const pairs: Array<[Touch | RoomTouch, Touch | RoomTouch]> = [
    [{ do: 'name', room: 'r2', name: 'Lisa' }, { do: 'name', room: 'r2', name: 'Gast' }], [{ do: 'is', room: 'r2', is: ['office'] }, { do: 'is', room: 'r2', is: ['storage'] }], [{ do: 'sides', room: 'r3', sides: [side(SIDE)] }, { do: 'out', room: 'r3' }],
    [{ do: 'join', room: 'r3', into: 'r2' }, { do: 'join', room: 'r3', into: 'r1' }], [{ do: 'move', photo: print, to: 'r1' }, { do: 'move', photo: print, to: 'r4' }], [{ floor: 2 }, { floor: 3 }], [{ building: 'x1' }, { building: 'x2' }]];
  for (const [now, before] of pairs.slice(0, 3)) {
    const at = (await touch(m.env, now, NOW - MIN)).kept!, got = await touch(m.env, before, NOW, OWNER, phone);
    assert.deepEqual([got.again?.why, got.again?.at, got.sun.set!.at], ['later', at, at], JSON.stringify(before));
  }
  for (const [now, before] of pairs.slice(4)) {
    const n = await made(), at = (await touch(n.env, now, NOW - MIN)).kept!, got = await touch(n.env, before, NOW, OWNER, phone);
    assert.deepEqual([got.again?.why, got.sun.set!.at], ['later', at], JSON.stringify(before));
  }
  const last = (await sun(m.env)).set!.at;
  assert.equal((await touch(m.env, { undo: last }, NOW, OWNER, { ...phone, at: last })).again, null);
  assert.equal(rooms(await sun(m.env)).r3!.sides[0] === SIDE, false, 'taken back, however long it waited');
});

test('a touch that is sent twice counts once, also when it was taken back in between', async () => {
  const m = await made(), first = await sun(m.env), its = (tap: string): Seen => late(first, 0, { tap });
  const t: RoomTouch = { do: 'sides', room: 'r1', sides: [side(STREET)] }, a = await touch(m.env, t, NOW, OWNER, its('tap-00000001'));
  const again = await touch(m.env, t, NOW + 5, OWNER, its('tap-00000001'));
  assert.deepEqual([again.kept, again.room, again.sun.set!.at], [a.kept, 'r1', a.kept], 'it has the number it got');
  const b = await touch(m.env, { do: 'sides', room: 'r2', sides: [side(SIDE)] }, NOW + 6, OWNER, its('tap-00000002'));
  assert.equal((await touch(m.env, t, NOW + 7, OWNER, its('tap-00000001'))).sun.set!.at, b.kept, 'nor does it come up again over what was said since');
  await touch(m.env, { undo: b.kept! }, NOW + 8, OWNER, its('tap-00000003'));
  const now = (await sun(m.env)).set!.at, twice = await touch(m.env, { undo: b.kept! }, NOW + 9, OWNER, its('tap-00000003'));
  assert.deepEqual([twice.sun.set!.at, twice.again, twice.kept], [now, null, now], 'an Undo too');
  await undo(m.env, NOW + 10);
  assert.equal((await sun(m.env)).set, null);
  const back = await touch(m.env, t, NOW + 11, OWNER, its('tap-00000001'));
  assert.deepEqual([back.sun.set, back.kept, rooms(back.sun).r1!.by], [null, a.kept, 'photos'], 'taken back is taken back, though nothing of it is left here');
  assert.equal((await touch(m.env, { do: 'name', room: 'r2', name: rooms(first).r2!.name }, NOW + 12, OWNER, its('tap-00000004'))).kept, null, 'and one that changes nothing has no number');
});

test('two copies of one touch at the same moment are one', async () => {
  const m = await made(), first = await sun(m.env), t: RoomTouch = { do: 'sides', room: 'r1', sides: [side(STREET)] }, seen = late(first, 0, { tap: 'tap-00000009' });
  const [a, b] = await Promise.all([touch(m.env, t, NOW, OWNER, seen), touch(m.env, t, NOW, OWNER, seen)]);
  assert.deepEqual([a.kept, a.kept === b.kept, (await sun(m.env)).last!.words], [(await sun(m.env)).set!.at, true, 'living room and kitchen']);
  await undo(m.env, NOW + 1);
  assert.equal((await sun(m.env)).set, null, 'one Undo has it back');
});
