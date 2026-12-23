// The sun over a home, from the run's door to a person's hand: what is to be worked out, what is stored and refused, whose lease it
// takes, and what a touch on Rooms and sides keeps. On real SQL, with Voorbeeldstraat 12's own row as the run makes it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, postAsIs, testDb } from './lib/testdb.ts';
import { touchOfBefore } from './lib/rooms.ts';
import { covered, floorOfBox, floorSaid, K, keyOf, saveTouch, sideOf, skyOfRoom, sunOf, treesBefore, yearAt, type Sun, type Touch } from './lib/sun.ts';
import { FX, GARDEN, KEY, rowOf, SIDE, STEPPED, STREET } from './lib/sun-fixture.ts';
import type { Room, Side } from './lib/sun-kit.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { propertyView } from './store.ts';

const NOW = Date.now(), DAY = 86_400_000;
const ROW = rowOf(NOW - 60_000);
const on = (room: Room, n: number): Touch => ({ room, side: keyOf(FX.row.sides[n]!), on: true }), off = (room: Room, n: number): Touch => ({ room, side: keyOf(FX.row.sides[n]!), on: false });

/** A database with homes in it, and a run that holds the lease. */
async function made(homes: Array<Record<string, unknown>> = [{ id: 'p_g', box: '101', address_key: KEY }]) {
  const m = testDb();
  for (const h of homes) {
    const p = { postcode: '2800', street: 'Voorbeeldstraat', number: '12', box: null, type: 'apartment', status: 'for_sale', merged_into: null, address_key: null, last_seen: NOW, ...h };
    m.raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, status, merged_into, address_key, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
      .run(...[p.id, p.postcode, p.street, p.number, p.box, p.type, p.status, p.merged_into, p.address_key, p.last_seen] as never[]);
  }
  const start = await post(m.env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 });
  assert.equal(start.status, 200, await start.clone().text());
  assert.ok((await start.json() as { steps: string[] }).steps.includes('sun'), 'the run is told that the site knows the step');
  return m;
}
const send = (env: any, rows: unknown[], more: object = {}) => postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows, ...more });
const todo = async (env: any, version = 1) => (await (await get(env, `/api/state?kind=sun&version=${version}`)).json()) as { rows: Array<Record<string, unknown>>; waiting: number };
const kept = (raw: any, id = 'p_g') => raw.prepare(`SELECT * FROM sun WHERE property_id = ?`).get(id);
/** The map's dots of a home whose living room nobody placed: when the sun is on any of these sides of it. */
const anySide = (floor: number, sides = [0, 1, 2]) => K.pack(K.lowest(sides.map((n) => K.skyOf(FX.row.sides[n]!, floor))), 3);
const touch = async (env: any, t: Touch, id = 'p_g', at = NOW) => (await saveTouch(env, id, OWNER, t, at))?.sun as Sun;

test('what is to be worked out: homes with a number that no run looked at, the best first', async () => {
  const { env, raw } = await made([{ id: 'p_a', address_key: 'a' }, { id: 'p_b', number: '10', address_key: 'b' }, { id: 'p_none', number: ' ' }, { id: 'p_gone', number: '11', status: 'gone' },
    { id: 'p_wal', number: '12', postcode: '1390' }, { id: 'p_far', number: '13', postcode: '4000' }, { id: 'p_joined', number: '14', merged_into: 'p_a' }]);
  raw.exec(`INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1)`);
  raw.exec(`INSERT INTO verdicts (property_id, run_id, judge_version, tier, score, why, models, input_hash, current, stage, at) VALUES ('p_b', 'r_1', 'v', 'maybe', 70, 'w', 'm', 'h', 1, 'assess', 1)`);
  const got = await todo(env);
  assert.deepEqual(got.rows.map((r) => r.property_id), ['p_b', 'p_a']);
  assert.equal(got.waiting, 2);
  assert.deepEqual(Object.keys(got.rows[0]!).sort(), ['address_id', 'address_key', 'box', 'building', 'lat', 'lon', 'number', 'postcode', 'property_id', 'street', 'type', 'year']);
  assert.equal((await get(env, '/api/state?kind=sun')).status, 400, 'the number of the sums is said');
  // The year is the newest its ads give: which of the buildings the height scan cannot know.
  const ad = (key: string, id: string, data: object) => raw.prepare(`INSERT INTO listings (key, source, source_id, url, property_id, data, hash, row_hash, first_seen, last_seen) VALUES (?1, 'site-a', ?1, 'https://x', ?2, ?3, 'h', ?1, 1, 1)`).run(key, id, JSON.stringify(data));
  ad('i:1', 'p_a', { build_year: 1998 }); ad('i:2', 'p_a', { build_year: '2018' }); ad('i:3', 'p_a', {}); ad('i:4', 'p_b', { build_year: null });
  assert.deepEqual((await todo(env)).rows.map((r) => [r.property_id, r.year]), [['p_b', null], ['p_a', 2018]]);
});

test('a home comes back for newer sums, another address, another building and an old failure, and not before', async () => {
  const { env, raw } = await made();
  assert.equal((await send(env, [ROW])).status, 200);
  assert.deepEqual((await todo(env)).rows, []);
  assert.equal(((await (await get(env, '/api/state?kind=sun&version=1&id=p_g')).json()) as { rows: unknown[] }).rows.length, 1, 'asked for by name');
  assert.equal((await todo(env, 2)).rows.length, 1, 'newer sums');
  raw.exec(`UPDATE properties SET address_key = '2800|voorbeeldstraat|16|101'`);
  assert.equal((await todo(env)).rows.length, 1, 'another address');
  raw.exec(`UPDATE properties SET address_key = '${KEY}'`);
  await touch(env, { building: '7000013' });
  assert.deepEqual((await todo(env)).rows.map((r) => r.building), ['7000013'], 'another building');
  await send(env, [{ property_id: 'p_g', looked_up_at: NOW, address_key: KEY, asked: '7000013', error: 'heights: no answer' }]);
  assert.deepEqual((await todo(env)).rows, [], 'a failure waits a day');
  raw.exec(`UPDATE sun SET looked_up_at = ${NOW - DAY}`);
  assert.equal((await todo(env)).rows.length, 1);
  await send(env, [{ property_id: 'p_g', looked_up_at: NOW, address_key: KEY, asked: '7000013', error: 'heights: no answer' }]);
  await touch(env, { building: null }, 'p_g', NOW + 1);
  assert.equal((await todo(env)).rows.length, 0, 'the register’s own again: worked out before the failure, and still right');
  await touch(env, { building: '7005381' }, 'p_g', NOW + 2);
  assert.equal((await todo(env)).rows.length, 1, 'a failure from before somebody pointed out another building waits for nothing');
});

test('a home whose address or building nobody knew is looked at again a month later: the register and the map grow', async () => {
  const { env, raw } = await made();
  assert.equal((await send(env, [ROW])).status, 200);
  const after = async (why: string | null, days: number) => {
    raw.prepare(`UPDATE sun SET why = ?, sides = CASE WHEN ? IS NULL THEN sides END, looked_up_at = ?`).run(why, why, NOW - days * DAY);
    return (await todo(env)).waiting;
  };
  for (const why of ['address', 'none']) assert.deepEqual([await after(why, 28), await after(why, 32)], [0, 1], why);
  assert.equal(await after('large', 90), 0, 'a block too large stays one');
  await send(env, [ROW]);
  assert.equal(await after(null, 90), 0, 'its sides stand');
});

test('one home in four of the queue is one whose last look failed, and a region can be asked for alone', async () => {
  const homes = Array.from({ length: 24 }, (_, i) => ({ id: `p_${String(i).padStart(2, '0')}`, number: String(i + 1), address_key: `k${i}`, postcode: i % 2 ? '1050' : '2800' }));
  const { env, raw } = await made(homes);
  await send(env, homes.slice(0, 12).map((h) => ({ property_id: h.id, looked_up_at: NOW - 60_000, address_key: h.address_key, asked: null, error: 'heights: no answer' })));
  raw.exec(`UPDATE sun SET looked_up_at = ${NOW - DAY}`);
  const got = (await todo(env)).rows.map((r) => Number(String(r.property_id).slice(2)) < 12);
  assert.deepEqual([got.length, got.slice(0, 8), got.slice(0, 12).filter(Boolean).length], [24, [false, false, false, true, false, false, false, true], 3]);
  const of = async (region: string) => (await (await get(env, `/api/state?kind=sun&version=1&region=${region}`)).json()) as { rows: Array<{ postcode: string }>; waiting: number };
  for (const [region, postcode] of [['be-bru', '1050'], ['be-vl', '2800']] as const) {
    const { rows, waiting } = await of(region);
    assert.deepEqual([waiting, [...new Set(rows.map((r) => r.postcode))]], [12, [postcode]], region);
  }
  assert.equal((await get(env, '/api/state?kind=sun&version=1&region=be-wal')).status, 400);
});

test('only the run that holds the lease writes', async () => {
  const { env, raw } = await made();
  assert.equal((await postAsIs(env, '/api/sun', { contract: 2, run: 'r_other', rows: [ROW] })).status, 409);
  assert.equal((await postAsIs(env, '/api/sun', { contract: 1, run: 'r_1', rows: [ROW] })).status, 400);
  assert.equal((await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [ROW] }, '')).status, 401);
  raw.exec(`UPDATE runs SET lease_until = ${NOW - 1}`);
  assert.equal((await send(env, [ROW])).status, 409, 'a lease that ran out');
  assert.equal(kept(raw), undefined);
});

test('a malformed row is refused whole, naming the row and the field', async () => {
  const { env, raw } = await made();
  const side = (more: object) => ({ sides: [{ ...FX.row.sides[0], ...more }], back: null });
  const bad: Array<[string, Record<string, unknown>]> = [
    ['property_id', { property_id: 'p g' }], ['looked_up_at', { looked_up_at: NOW + DAY }], ['version', { version: 0 }], ['why', { why: 'tired' }], ['stray', { stray: 1 }],
    ['x', { lat: 48.8 }], ['building', { building: null }], ['sides', { sides: [] }], ['sides', side({ az: 360 })], ['sides', side({ az: 12.5 })], ['sides', side({ street: 'near' })],
    ['sides', side({ sky: ['"'] })], ['sides', side({ sky: ['~'.repeat(134)], first: 0 })], ['sides', side({ sky: [] })], ['sides', side({ walls: [[1, 2, 3]] })], ['sides', side({ walls: [[1, 2, 3, 4]] })], ['sides', side({ walls: [[1, 2, 3, 4, -1]] })],
    ['sides', side({ air: undefined })], ['sides', side({ air: { first: 0, sky: ['"'] } })], ['sides', side({ bare: { first: 200, sky: [''] } })], ['sides', { why: 'none' }],
    ['plan', { plan: { reach: 320, houses: [['1', [1, 2, 3]]], streets: [] } }], ['plan', { plan: { reach: 320, houses: [], streets: [], more: 1 } }], ['plan', { plan: { reach: 320, houses: [], streets: [], storey: 2.7 } }], ['plan', { plan: { reach: 320, houses: [], streets: [], storey: 240 } }], ['top', { top: -1 }], ['back', { back: 9 }],
  ];
  for (const [field, change] of bad) {
    const res = await send(env, [{ ...ROW, ...change }]), said = (await res.json() as { error: string }).error;
    assert.equal(res.status, 400, `${field}: ${JSON.stringify(change).slice(0, 80)}`);
    assert.match(said, new RegExp(`^sun 1 \\(.*\\): "${field}" `));
  }
  assert.equal((await send(env, [ROW, ROW])).status, 400, 'a home twice');
  assert.equal((await send(env, Array.from({ length: 41 }, (_, i) => ({ ...ROW, property_id: `p_${i}` })))).status, 400, 'too many');
  assert.equal(kept(raw), undefined);
});

test('a look that failed takes nothing away', async () => {
  const { env, raw } = await made();
  await send(env, [ROW]);
  assert.equal((await send(env, [{ property_id: 'p_g', looked_up_at: NOW, address_key: KEY, asked: null, error: 'outlines: no answer' }])).status, 200);
  const r = kept(raw);
  assert.deepEqual([r.error, r.version, r.building, JSON.parse(r.sides).length], ['outlines: no answer', 1, FX.row.building, 3]);
  await send(env, [ROW]);
  assert.equal(kept(raw).error, null);
});

test('a home with no known building has a reason, a drawing and no sides', async () => {
  const { env } = await made();
  assert.equal((await send(env, [{ ...ROW, why: 'two', building: null, sides: [], top: null, back: null, plan: { reach: 320, houses: [], streets: [] } }])).status, 200);
  const sun = (await sunOf(env, 'p_g', []))!;
  assert.deepEqual([sun.why, sun.sides.length, sun.plan!.reach], ['two', 0, 320]);
  assert.equal((await send(env, [{ ...ROW, why: 'address', building: null, sides: [], plan: null, x: null, y: null, lat: null, lon: null, top: null, back: null }])).status, 200, 'an address nobody can place');
});

test('rooms are put on sides and taken off, and the score follows at once', async () => {
  const { env, raw } = await made();
  await send(env, [ROW]);
  assert.deepEqual([kept(raw).score, kept(raw).dots], [null, anySide(1)], 'nobody said where the living room is');
  let sun = await touch(env, on('living', GARDEN));
  assert.deepEqual(sun.placed, [{ room: 'living', sides: [GARDEN], from: 'hand' }]);
  const living = K.judge('living', K.hours(K.skyOf(FX.row.sides[GARDEN]!, 1), K.year(51, 4.5)), true);
  assert.deepEqual([kept(raw).score, kept(raw).say], [K.score([living]).score, living.say], 'and its year in words, for the row of a list');
  assert.match(kept(raw).say, /^\d+ hours a day in December, up to \d+ in June$/);
  await touch(env, on('living', SIDE));
  await touch(env, on('terrace', GARDEN));
  await touch(env, on('kitchen', GARDEN));
  sun = await touch(env, on('bedroom', STREET));
  assert.deepEqual(sun.placed.map((p) => p.room), ['living', 'terrace', 'kitchen', 'bedroom']);
  assert.deepEqual([kept(raw).score, kept(raw).dots.length], [80, 45]);
  sun = await touch(env, off('living', SIDE));
  assert.deepEqual(sun.placed[0]!.sides, [GARDEN], 'off it');
  sun = await touch(env, off('living', GARDEN));
  assert.deepEqual([sun.placed.map((p) => p.room), kept(raw).score, kept(raw).say, kept(raw).dots], [['terrace', 'kitchen', 'bedroom'], null, null, anySide(1)], 'off its last side: not known again');
  sun = await touch(env, { room: 'terrace', none: true });
  assert.deepEqual([sun.rooms.terrace, sun.placed.map((p) => p.room)], [[], ['kitchen', 'bedroom']], 'it has none');
  sun = await touch(env, { room: 'terrace', none: false });
  assert.equal(sun.rooms.terrace, undefined, 'not known');
});

test('until somebody says where the living room is, the map’s dots are of all its sides, on the floor there is', async () => {
  const { env, raw } = await made([{ id: 'p_g', address_key: KEY }]), again = async () => (await send(env, [], { rescore: true })).json();
  await send(env, [ROW]);
  assert.deepEqual([kept(raw).score, kept(raw).dots], [null, anySide(1)], 'no floor known: the first');
  raw.exec(`INSERT INTO listings (key, property_id, source, source_id, url, hash, row_hash, first_seen, last_seen, data) VALUES ('site-a:1', 'p_g', 'site-a', '1', 'https://x', 'h', 'h', 1, 1, '{"floor": 4}')`);
  await again();
  assert.notEqual(anySide(4), anySide(1));
  assert.equal(kept(raw).dots, anySide(4), 'the ad told its floor since');
  const was = kept(raw).scored;
  await again();
  assert.equal(kept(raw).scored, was, 'and that is done once');
  await touch(env, { floor: 0 });
  assert.equal(kept(raw).dots, anySide(0), 'a floor alone says nothing of a living room');
  await touch(env, on('living', GARDEN));
  assert.equal(kept(raw).dots, anySide(0, [GARDEN]), 'known: of its own side');
  await touch(env, { building: '7000013' });
  assert.deepEqual([kept(raw).score, kept(raw).dots], [null, null], 'another building, whose sides nobody knows yet');
  await send(env, [{ ...ROW, asked: '7000013', building: '7000013' }]);
  assert.equal(kept(raw).dots, anySide(0));
  for (let n = 0; n < 3; n++) await touch(env, { undo: (await sunOf(env, 'p_g', null))!.set!.at });
  assert.deepEqual([(await sunOf(env, 'p_g', null))!.set, kept(raw).dots], [null, null], 'all taken back: these are the walls of a building nobody points at any more');
  await again();
  assert.equal(kept(raw).dots, null);
});

test('a tap that comes twice is one tap', async () => {
  const { env, raw } = await made();
  await send(env, [ROW]);
  const past = () => JSON.parse((raw.prepare(`SELECT undo FROM sun_set`).get() as { undo: string }).undo).length;
  for (const t of [on('living', GARDEN), on('living', SIDE), off('living', SIDE), { room: 'terrace', none: true }, { floor: 3 }] as Touch[]) {
    const once = await touch(env, t), was = past(), again = await touch(env, t, 'p_g', NOW + 5);
    assert.deepEqual([again.set!.at, again.placed, past()], [once.set!.at, once.placed, was], JSON.stringify(t));
  }
  const sun = (await sunOf(env, 'p_g', null))!, at = sun.set!.at;
  assert.equal((await touch(env, { undo: at })).floor.floor, 1);
  assert.equal((await touch(env, { undo: at })).rooms.terrace!.length, 0, 'the same Undo, sent again, takes nothing more back');
});

test('the floor is a person\u2019s, else the ad\u2019s, else the box number\u2019s; rooms set by hand say nothing of it', async () => {
  const { env, raw } = await made();
  await send(env, [ROW]);
  assert.deepEqual((await touch(env, on('living', STREET))).floor, { floor: 1, from: 'box' }, 'box 101 is on the first');
  const first = kept(raw).score, live = async () => (await send(env, [], { rescore: true })).json();
  raw.exec(`INSERT INTO listings (key, property_id, source, source_id, url, hash, row_hash, first_seen, last_seen, data) VALUES ('site-a:1', 'p_g', 'site-a', '1', 'https://x', 'h', 'h', 1, 1, '{"floor": 3}')`);
  assert.deepEqual((await sunOf(env, 'p_g', null))!.floor, { floor: 3, from: 'ad' });
  await live();
  assert.ok(kept(raw).score > first, 'the ad’s word came after the touch: the next run makes the score of the floor the page shows');
  const at = kept(raw).scored;
  await live();
  assert.equal(kept(raw).scored, at, 'and not again');
  raw.exec(`UPDATE properties SET type = 'house'`);
  await live();
  assert.notEqual(kept(raw).scored, at, 'nor does it stand for a flat that turns out a house');
  raw.exec(`UPDATE properties SET type = 'apartment'`);
  raw.exec(`UPDATE listings SET data = '{"floor": 0}'`);
  assert.deepEqual((await sunOf(env, 'p_g', null))!.floor, { floor: 1, from: 'box' }, 'a 0 the door denies is one nobody filled in');
  raw.exec(`UPDATE listings SET data = '{"floor": 9}'`);
  assert.deepEqual((await sunOf(env, 'p_g', null))!.floor, { floor: 1, from: 'box' }, 'a floor the building does not have is no floor');
  assert.deepEqual((await touch(env, { floor: 2 })).floor, { floor: 2, from: 'hand' });
  const sun = (await sunOf(env, 'p_g', null))!;
  assert.deepEqual((await touch(env, { undo: sun.set!.at })).floor, { floor: 1, from: 'box' }, 'taken back: the ad\u2019s word again, or the box\u2019s');
});

test('an ad still for sale says the floor before one that is gone, on every page and for the score', async () => {
  const { env, raw } = await made();
  await send(env, [ROW]);
  await touch(env, on('living', STREET));
  const ad = raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, hash, row_hash, first_seen, last_seen, missed_runs, gone, data) VALUES (?1, 'p_g', 'site-a', ?1, 'https://x', 'h', 'h', ?2, 1, ?3, ?4, ?5)`);
  ad.run('site-a:old', 1, 3, 1, '{"floor": 1}');
  const live = async () => { await send(env, [], { rescore: true }); return kept(raw).score; }, low = await live();
  assert.deepEqual((await sunOf(env, 'p_g', null))!.floor, { floor: 1, from: 'ad' }, 'where no other says it, the one that is gone does');
  ad.run('site-a:new', 2, 0, 0, '{"floor": 3}');
  assert.deepEqual((await sunOf(env, 'p_g', null))!.floor, { floor: 3, from: 'ad' });
  assert.deepEqual((await propertyView(env, OWNER_HUNT, 'p_g'))!.listings.map((l) => l.key), ['site-a:new', 'site-a:old'], 'and the home’s page hands them over in that order');
  assert.ok(await live() > low, 'the next run makes the score of the floor the page shows');
});

test('a house has its garden behind it by the map, until a person says otherwise', async () => {
  const { env, raw } = await made([{ id: 'p_g', type: 'house', address_key: KEY }]);
  await send(env, [ROW]);
  let sun = (await sunOf(env, 'p_g', null))!;
  assert.deepEqual([sun.placed, sun.floor, sun.shown], [[{ room: 'garden', sides: [FX.row.back], from: 'map' }], { floor: null, from: null }, 0]);
  assert.equal(kept(raw).score, null, 'a garden alone is no score');
  await touch(env, on('living', STREET));
  const both = kept(raw).score;
  sun = await touch(env, on('garden', SIDE));
  assert.deepEqual(sun.placed[1], { room: 'garden', sides: [SIDE, GARDEN].sort(), from: 'hand' }, 'another side as well');
  await touch(env, off('garden', SIDE));
  sun = await touch(env, off('garden', GARDEN));
  assert.deepEqual([sun.rooms.garden, sun.placed.map((p) => p.room)], [[], ['living']], 'off the map\u2019s side: not there');
  assert.notEqual(kept(raw).score, both, 'the map\u2019s garden counted');
  assert.equal(await touch(env, { floor: 2 }).then((s) => s.set!.floor), null, 'a house has no floor to say');
});

test('Undo goes back a touch at a time, to nothing set at all', async () => {
  const { env, raw } = await made();
  await send(env, [ROW]);
  await touch(env, on('living', GARDEN));
  await touch(env, { floor: 3 });
  const high = kept(raw).score, undo = async () => touch(env, { undo: (await sunOf(env, 'p_g', null))!.set?.at ?? 0 });
  assert.equal((await undo()).shown, 1);
  assert.ok(kept(raw).score <= high);
  const sun = await undo();
  assert.deepEqual([sun.set, sun.placed, kept(raw).score, kept(raw).say, kept(raw).dots], [null, [], null, null, anySide(1)]);
  assert.equal(((await (await send(env, [], { rescore: true })).json()) as { next: null }).next, null);
  assert.equal(kept(raw).dots, anySide(1), 'as the next run would have it');
  assert.equal((await undo()).set, null, 'nothing left to take back');
  for (let i = 0; i < 30; i++) await touch(env, { floor: i % 2 ? 2 : 3 });
  assert.equal(JSON.parse((raw.prepare(`SELECT undo FROM sun_set`).get() as { undo: string }).undo).length, 20, 'twenty are kept');
});

test('a floor stops at the roof and the ground; another building asks its rooms anew', async () => {
  const { env } = await made();
  await send(env, [ROW]);
  assert.equal((await touch(env, { floor: 40 })).floor.floor, FX.row.top);
  assert.equal((await touch(env, { floor: -3 })).floor.floor, 0);
  await touch(env, on('living', GARDEN));
  const sun = await touch(env, { building: '7000013' });
  assert.deepEqual([sun.why, sun.sides, sun.rooms, sun.floor.floor], ['soon', [], {}, 0]);
  const back = await touch(env, { undo: sun.set!.at });
  assert.deepEqual([back.why, back.placed.map((p) => p.sides)], [null, [[GARDEN]]]);
});

test('a home no run will look at says so', async () => {
  const { env } = await made([{ id: 'p_g', address_key: KEY }, { id: 'p_street', number: null }, { id: 'p_gone', status: 'gone' }]);
  assert.deepEqual(await Promise.all(['p_g', 'p_street', 'p_gone'].map(async (id) => (await sunOf(env, id, []))!.why)), ['soon', 'never', 'gone']);
  assert.equal(await sunOf(env, 'p_nobody', []), null);
});

test('two taps at once are both kept', async () => {
  const { env, between } = await made();
  await send(env, [ROW]);
  await touch(env, on('living', GARDEN));
  between(/INSERT INTO sun_set/, () => touch(env, on('kitchen', STREET)));
  const sun = await touch(env, on('terrace', GARDEN));
  assert.deepEqual(sun.placed.map((p) => p.room), ['living', 'terrace', 'kitchen']);
});

test('two people’s first taps at once are both kept', async () => {
  const { env, between } = await made();
  await send(env, [ROW]);
  between(/INSERT INTO sun_set/, () => touch(env, on('kitchen', STREET)));
  assert.deepEqual((await touch(env, on('living', GARDEN))).placed.map((p) => p.room), ['living', 'kitchen']);
});

test('a tap is later than those on every other home, though the clock of the machine that wrote them ran ahead', async () => {
  const { env, raw } = await made([{ id: 'p_g', address_key: KEY }, { id: 'p_u', box: '201', address_key: '2800|voorbeeldstraat|12|201' }]);
  await send(env, [ROW, { ...ROW, property_id: 'p_u', address_key: '2800|voorbeeldstraat|12|201' }]);
  await touch(env, on('living', GARDEN), 'p_u', NOW + 5);
  await touch(env, on('living', GARDEN), 'p_g', NOW);
  await touch(env, on('kitchen', STREET), 'p_g', NOW + 90);
  assert.deepEqual(raw.prepare(`SELECT property_id AS id, at FROM sun_set ORDER BY at`).all().map((r) => ({ ...r })), [{ id: 'p_u', at: NOW + 5 }, { id: 'p_g', at: NOW + 90 }]);
  await touch(env, on('kitchen', STREET), 'p_u', NOW + 80);
  assert.equal((raw.prepare(`SELECT MAX(at) AS at, property_id AS id FROM sun_set`).get() as { id: string }).id, 'p_u', 'the lists and the dots, kept until the newest one moves, see it');
});

test('new sums that land between a tap and its write are never given the score of the old ones', async () => {
  const { env, raw, between } = await made();
  await send(env, [ROW]);
  const dark = FX.row.sides.map((s) => ({ ...s, first: 0, sky: s.sky.map(() => '') }));
  between(/INSERT INTO sun_set/, () => send(env, [{ ...ROW, looked_up_at: NOW - 1000, sides: dark }]));
  await touch(env, on('living', GARDEN));
  assert.equal(kept(raw).score, null, 'none yet');
  await send(env, [], { rescore: true });
  assert.deepEqual([kept(raw).score, kept(raw).say], [0, 'No sun in December or June'], 'the next run works it out by the sides there are');
});

test('more scores than one call makes anew: the answer says from where to go on', async () => {
  const homes = Array.from({ length: 20 }, (_, i) => ({ id: `p_${String(i).padStart(2, '0')}`, number: String(i + 1), address_key: `k${i}` }));
  const { env, raw } = await made(homes);
  await send(env, homes.map((h) => ({ ...ROW, property_id: h.id, address_key: h.address_key })));
  for (const h of homes) await touch(env, on('living', GARDEN), h.id);
  raw.exec(`UPDATE sun SET scored = 'old', score = 1, say = NULL`);
  const left = () => (raw.prepare(`SELECT COUNT(*) AS n FROM sun WHERE score = 1`).get() as { n: number }).n;
  let from: boolean | string | null = true, calls = 0;
  while (from !== null && calls++ < 9) {
    from = ((await (await send(env, [], { rescore: from })).json()) as { next: string | null }).next;
    assert.equal(left(), Math.max(0, 20 - 8 * calls), `after call ${calls}`);
  }
  assert.equal(calls, 3);
});

test('homes with no rooms set are made anew by the many, and one with rooms counts for more', async () => {
  const homes = Array.from({ length: 60 }, (_, i) => ({ id: `p_${String(i).padStart(2, '0')}`, number: String(i + 1), address_key: `k${i}` }));
  const { env, raw } = await made(homes);
  for (let i = 0; i < 60; i += 20) await send(env, homes.slice(i, i + 20).map((h) => ({ ...ROW, property_id: h.id, address_key: h.address_key })));
  for (const h of homes.slice(40)) await touch(env, on('living', GARDEN), h.id);
  raw.exec(`UPDATE sun SET scored = 'old'`);
  const left = () => (raw.prepare(`SELECT COUNT(*) AS n FROM sun WHERE scored = 'old'`).get() as { n: number }).n, after: number[] = [];
  let from: boolean | string | null = true;
  while (from !== null && after.length < 9) {
    from = ((await (await send(env, [], { rescore: from })).json()) as { next: string | null }).next;
    after.push(left());
  }
  assert.deepEqual(after, [28, 12, 4, 0], 'thirty-two; the eight that were left and eight with rooms; eight; four');
});

test('rooms set by hand follow a home that is joined to another, and go back when it is taken apart', async () => {
  const { env, raw } = await made([{ id: 'p_g', box: '101', address_key: KEY }, { id: 'p_h', number: '12', box: 'A', address_key: '2800|voorbeeldstraat|12|a' }]);
  await send(env, [ROW, { ...ROW, property_id: 'p_h', address_key: '2800|voorbeeldstraat|12|a' }]);
  await touch(env, on('living', GARDEN), 'p_h');
  raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`);
  assert.deepEqual((await sunOf(env, 'p_g', []))!.placed, [{ room: 'living', sides: [GARDEN], from: 'hand' }]);
  assert.equal(kept(raw).score, null, 'the list learns it from the next run');
  const said = await (await send(env, [], { rescore: true })).json() as { next: string | null };
  assert.equal(said.next, null);
  assert.ok(kept(raw).score > 0);
  raw.exec(`UPDATE properties SET merged_into = NULL WHERE id = 'p_h'`);
  assert.deepEqual((await sunOf(env, 'p_g', []))!.placed, []);
  await send(env, [], { rescore: true });
  assert.equal(kept(raw).score, null);
});

test('two homes with rooms set by hand, joined: of each room the later word stands, every tap is kept, and Undo takes back what was said of this one', async () => {
  const { env, raw } = await made([{ id: 'p_g', box: '101', address_key: KEY }, { id: 'p_h', number: '12', box: 'A', address_key: '2800|voorbeeldstraat|12|a' }]);
  await send(env, [ROW, { ...ROW, property_id: 'p_h', address_key: '2800|voorbeeldstraat|12|a' }]);
  await touch(env, on('living', GARDEN));
  await touch(env, on('living', STREET), 'p_h', NOW + 5);
  raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'`);
  let sun = await touch(env, on('terrace', GARDEN), 'p_g', NOW + 6);
  assert.deepEqual(sun.placed.map((p) => [p.room, p.sides]), [['living', [STREET]], ['terrace', [GARDEN]]], 'the home’s own older rooms are no obstacle');
  const undo = async () => (sun = await touch(env, { undo: sun.set!.at }, 'p_g', NOW + 7));
  assert.deepEqual((await undo()).placed.map((p) => [p.room, p.sides]), [['living', [STREET]]]);
  const score = kept(raw).score;
  assert.equal(sun.last!.words, 'living room');
  await undo();
  assert.deepEqual([sun.placed.map((p) => [p.room, p.sides]), sun.set!.property_id, sun.last, kept(raw).score], [[['living', [STREET]]], 'p_h', null, score], 'what was said of the other stands as it did');
  assert.deepEqual((await undo()).placed.map((p) => p.room), ['living'], 'and is not this home’s to take back');
  raw.exec(`UPDATE properties SET merged_into = NULL WHERE id = 'p_h'`);
  assert.deepEqual([(await sunOf(env, 'p_g', null))!.placed, (await sunOf(env, 'p_h', null))!.placed.map((p) => p.sides)], [[], [[STREET]]], 'apart again, each has its own');
});

test('a flat has the sides that are free on its floor, and a room keeps the one it was put on upstairs', async () => {
  const { env, raw } = await made();
  await send(env, [{ ...ROW, sides: STEPPED }]);
  let sun = (await sunOf(env, 'p_g', null))!;
  assert.deepEqual([sun.shown, sun.on, sun.sides.length], [1, [GARDEN, STREET], 3], 'a neighbour stands against the north-east side up to the second');
  sun = await touch(env, on('living', SIDE));
  assert.equal(sun.set, null, 'nobody can touch a side the floor does not have');
  await touch(env, { floor: 3 });
  sun = await touch(env, on('living', SIDE));
  assert.deepEqual([sun.on, sun.placed[0]!.sides], [[0, 1, 2], [SIDE]]);
  const high = kept(raw).score;
  assert.ok(high !== null);
  sun = await touch(env, { floor: 2 });
  assert.deepEqual([sun.placed, kept(raw).score, kept(raw).dots], [[], null, anySide(2, [GARDEN, STREET])], 'one floor down that side is a wall: not known');
  assert.deepEqual([(await touch(env, { floor: 3 })).placed[0]!.sides, kept(raw).score], [[SIDE], high], 'and up again it is there');
  await touch(env, { floor: 1 });
  sun = await touch(env, on('living', GARDEN));
  assert.deepEqual(sun.rooms.living, [keyOf(FX.row.sides[GARDEN]!)], 'placed anew, it leaves the side it had upstairs');
});

test('with no floor known, a flat is shown on the first that has a side', async () => {
  const { env } = await made([{ id: 'p_g', address_key: KEY }]), up = (s: Side) => ({ ...s, walls: s.walls.map((w) => [...w.slice(0, 4), 2]) });
  await send(env, [{ ...ROW, sides: FX.row.sides.map(up) }]);
  assert.deepEqual([(await sunOf(env, 'p_g', []))!.shown, (await sunOf(env, 'p_g', []))!.on.length], [2, 3]);
  assert.deepEqual((await touch(env, { floor: 1 })).on, [], 'on the floor somebody says, there may be none');
});

test('a garden is seen from the ground, a terrace from where one sits, a house’s bedroom from its first floor', async () => {
  const { env } = await made([{ id: 'p_g', address_key: KEY }, { id: 'p_h', type: 'house', address_key: '2800|voorbeeldstraat|12|' }]);
  const marked = (n: number) => ({ first: 0, sky: [0, 1, 2, 3, 4].map((f) => K.LETTERS[n + f]!.repeat(10)) });   // each skyline says where it is from
  const sides = FX.row.sides.map((s) => ({ ...s, ...marked(10), air: marked(20) }));
  await send(env, [{ ...ROW, sides }, { ...ROW, property_id: 'p_h', address_key: '2800|voorbeeldstraat|12|', sides }]);
  const flat = (await sunOf(env, 'p_g', [{ data: { floor: 3 } }]))!, house = (await sunOf(env, 'p_h', []))!, from = (s: Sun, room: Room) => skyOfRoom({ room, sides: [GARDEN] }, s)[0]! * 2;
  assert.deepEqual((['living', 'kitchen', 'bedroom', 'terrace', 'garden'] as Room[]).map((r) => from(flat, r)), [13, 13, 13, 23, 20]);
  assert.deepEqual((['living', 'kitchen', 'bedroom', 'terrace', 'garden'] as Room[]).map((r) => from(house, r)), [10, 10, 11, 20, 20]);
  assert.deepEqual([covered(flat, 'living'), covered(flat, 'garden'), covered({ ...flat, shown: 4 }, 'terrace'), covered({ ...flat, top: null }, 'terrace'), covered(house, 'living')], [true, false, false, true, false], 'a balcony may hang over what has a floor above it');
});

test('trees are named where they take an hour of some month from a room’s windows', async () => {
  const { env } = await made();
  await send(env, [ROW]);
  await touch(env, on('living', GARDEN));
  await touch(env, on('terrace', GARDEN));
  const sun = await touch(env, on('bedroom', STREET)), garden = FX.row.sides[GARDEN]!;
  const day = (bare: boolean) => K.hours(skyOfRoom({ room: 'living', sides: [GARDEN] }, sun, bare), yearAt(sun.lat, sun.lon)).map((m) => m[0]! + m[1]! + m[2]!);
  const most = Math.max(...day(true).map((h, i) => h - day(false)[i]!));
  assert.ok(garden.bare && most > 0, 'trees stand behind it');
  assert.deepEqual(treesBefore(sun.placed, sun), most >= 1 ? ['living'] : [], `at most ${most.toFixed(2)} hours`);
  const open = { ...sun, sides: sun.sides.map((s, n) => (n === GARDEN ? { ...s, bare: { first: 0, sky: s.sky.map(() => K.LETTERS[0]!.repeat(133)) } } : s)) };
  assert.deepEqual(treesBefore(open.placed, open), ['living'], 'never the terrace, whose trees are not told apart, nor a room on another side');
});

test('a room keeps its side when the sums count the sides anew', () => {
  const sides = FX.row.sides, turned = [...sides].reverse().map((s) => ({ ...s, az: (s.az + 6) % 360 }));
  for (const s of sides) assert.equal(turned[sideOf(keyOf(s), turned)]!.length, s.length);
  assert.equal(sideOf('130s', sides), -1, 'a side on the street is not the one behind');
  assert.equal(sideOf('220', sides), -1, 'nothing faces that way');
  assert.equal(sideOf('nonsense', sides), -1);
  assert.equal(touchOfBefore({ home: 'p_g', house: false, top: 4, shown: 1, sides, reading: null, state: 'soon', newer: false, ads: [], read: null, rows: [], map: {} }, { room: 'living', side: '220', on: true }), null);
});

test('floors are counted from the roof: an ad just above the highest is on it, and one far above is on none', () => {
  const said = (floor: number | null, box: string | null, top: number | null) => floorSaid([{ data: { floor } }], box, top, false);
  assert.deepEqual(said(9, null, 9), { floor: 9, from: 'ad' });
  assert.deepEqual([said(10, null, 9), said(11, null, 9)], [{ floor: 9, from: 'ad', ad: 10 }, { floor: 9, from: 'ad', ad: 11 }], 'thirty metres are ten floors of three, and eleven of the old');
  assert.deepEqual(said(12, null, 9), { floor: null, from: null, ad: 12 });
  assert.deepEqual([said(1, null, 0), said(2, null, 0)], [{ floor: 0, from: 'ad', ad: 1 }, { floor: null, from: null, ad: 2 }]);
  assert.deepEqual(said(10, '0302', 9), { floor: 3, from: 'box' }, 'a door on a floor it does have says more');
  assert.deepEqual(said(40, null, null), { floor: 40, from: 'ad' }, 'a roof nobody measured shuts nothing out');
  assert.deepEqual(floorSaid([{ data: { floor: 10 } }], null, 9, true), { floor: null, from: null });
});

test('a floor read from a box number, only where the number is written by the rule', () => {
  const cases: Array<[string | null, number | null]> = [['0101', 1], ['0405', 4], ['0010', 0], ['03.02', 3], ['7.03', 7], ['201', 2], ['001', 0], ['A1.1', 1], ['A 0402', 4], ['B5.02', 5], ['12.04', 12],
    ['245', null], ['4311', null], ['72', null], ['3', null], ['A', null], ['2D', null], ['2ème', null], [null, null], ['', null]];
  for (const [box, floor] of cases) assert.equal(floorOfBox(box), floor, String(box));
});
