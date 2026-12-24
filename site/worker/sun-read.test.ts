// The rooms of a home as the run's reader saw them in its photos: which homes it is handed, what is stored and refused, and what a reading
// changes: under a person's word, over the map's, for the building it is of. On real SQL, with Voorbeeldstraat 12's own sums.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, postAsIs, testDb } from './lib/testdb.ts';
import { ROOMS } from './lib/sun-kit.ts';
import { K, keyOf, saveTouch, sunOf, type Sun, type Touch } from './lib/sun.ts';
import { FX, GARDEN, HOME, KEY, printOf, readOf, rowOf, seedHome, SIDE, sidesRead, STEPPED, STREET } from './lib/sun-fixture.ts';
import type { Room, Side } from './lib/sun-kit.ts';
import { separateAd } from './same.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

const NOW = Date.now(), DAY = 86_400_000, READER = '30c849b6b4f9', OF = NOW - 3_600_000;
const wall = (n: number) => keyOf(FX.row.sides[n]!);
const touch = async (env: any, t: Touch, at = NOW) => (await saveTouch(env, 'p_g', OWNER, t, at))?.sun as Sun;
const sun = async (env: any, id = 'p_g') => (await sunOf(env, id, null))!;
const said = (s: Sun) => ROOMS.flatMap((room) => s.standing.rooms.filter((r) => r.id === room && r.sides.length).map((r) => [room, r.sides, r.by]));
const kept = (raw: any, id = 'p_g') => raw.prepare(`SELECT score, say, dots, scored FROM sun WHERE property_id = ?`).get(id);
const moved = (raw: any) => (raw.prepare(`SELECT sun FROM data_version`).get() as { sun: number }).sun;

/** Homes with their sums, each with an ad of three photos and the score it was given, and a run that holds the lease. `read`: its rooms were read, at OF. */
async function made(homes: Array<Record<string, unknown>> = [{ id: 'p_g' }]) {
  const m = testDb();
  m.raw.exec(`INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1)`);
  assert.equal((await post(m.env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 })).status, 200);
  for (const [i, h] of homes.entries()) {
    const p = { box: null, type: 'apartment', status: 'for_sale', merged_into: null, address_key: `${KEY}.${i}`, first_seen: 1, score: 80, photos: 3, worked: true, floor: null, read: false, ...h };
    m.raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, living_m2, status, merged_into, address_key, first_seen, last_seen) VALUES (?, '2800', 'Voorbeeldstraat', '12', ?, ?, 2, 85, ?, ?, ?, ?, ?)`)
      .run(...[p.id, p.box, p.type, p.status, p.merged_into, p.address_key, p.first_seen, NOW] as never[]);
    ad(m.raw, String(p.id), 1, Number(p.photos), p.floor === null ? {} : { floor: p.floor }, p.status === 'gone' ? 1 : 0);
    if (p.score !== null) m.raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, judge_version, tier, score, why, models, input_hash, current, stage, at) VALUES (?, ?, 'r_1', 'v', 'maybe', ?, 'w', 'm', 'h', 1, 'assess', 1)`).run(...[`${p.id}:r_1:assess`, p.id, p.score] as never[]);
    if (p.read) seedHome(m.raw, String(p.id), OF, p.read === true ? HOME : p.read);
    if (p.worked) assert.equal((await postAsIs(m.env, '/api/sun', { contract: 2, run: 'r_1', rows: [{ ...rowOf(NOW - 60_000), property_id: p.id, address_key: p.address_key }] })).status, 200);
  }
  return m;
}
function ad(raw: any, home: string, n: number, photos: number, more: object = {}, gone = 0) {
  const data = { photos: Array.from({ length: photos }, (_, i) => `https://img.test/${n}/${i + 1}.jpg`), description: 'Mooi "appartement" \n met terras', build_year: 1968, price: 1, ...more };
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, gone, missed_runs, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, 'https://x.test', ?, 'h', 'h', ?, 3, ?, 1)`)
    .run(`site-a:${home}.${n}`, home, `${home}.${n}`, JSON.stringify(data), gone, n);
}
const send = (env: any, rows: unknown[], more: object = {}) => postAsIs(env, '/api/rooms', { contract: 2, run: 'r_1', rows, ...more });
const ok = async (env: any, rows: unknown[]) => { const r = await send(env, rows); assert.equal(r.status, 200, await r.clone().text()); return r.json(); };
const todo = async (env: any, { version = 1, reader = READER, most = 10 } = {}) => {
  const r = await get(env, `/api/state?kind=rooms&version=${version}&reader=${reader}&most=${most}`);
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()) as { waiting: number; rows: Array<Record<string, any>> };
};
const ids = (t: { rows: Array<Record<string, any>> }) => t.rows.map((r) => r.property_id);

test('what is to be read: homes worth opening whose sides are known and whose rooms were read, one of them a room that is asked a side; the shortlist first, then the best, of equals the newest', async () => {
  const { env, raw } = await made([
    { id: 'p_unread', score: 95, read: false }, { id: 'p_wet', score: 95, read: { ...HOME, rooms: [HOME.rooms[3]!], photos: [{ ...HOME.photos[3]!, n: 1, in: 'r4' }], flags: [], all: 1 } },
    ...[{ id: 'p_good', score: 70 }, { id: 'p_best', score: 91 }, { id: 'p_newer', score: 70, first_seen: 9 }, { id: 'p_low', score: 64 }, { id: 'p_none', score: null },
    { id: 'p_saved', score: 40 }, { id: 'p_opened', score: null }, { id: 'p_under', score: null }, { id: 'p_gone', score: 90, status: 'gone' }, { id: 'p_unworked', score: 90, worked: false }].map((h) => ({ read: true, ...h }))]);
  raw.prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) VALUES (?, 'p_saved', 'visiting', ?, 1)`).run(OWNER_HUNT, OWNER);
  raw.exec(`INSERT INTO properties (id, merged_into, first_seen, last_seen) VALUES ('p_old', 'p_under', 1, 1)`);
  for (const id of ['p_opened', 'p_opened', 'p_old', 'p_best']) raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (1, ?, 'page')`).run(id);
  const got = await todo(env);
  assert.deepEqual(ids(got), ['p_saved', 'p_best', 'p_newer', 'p_good', 'p_opened', 'p_under'], 'one opened under the name of an ad since joined to it, too');
  assert.equal(got.waiting, 6);
  const two = await todo(env, { most: 2 });
  assert.deepEqual([ids(two), two.waiting], [['p_saved', 'p_best'], 6]);
  assert.deepEqual(await todo(env, { most: 0 }), { waiting: 6, rows: [] });
  assert.deepEqual(await todo(env, { version: 2 }), { waiting: 0, rows: [] }, 'sides by newer sums are not there yet');
  for (const q of ['version=1&most=5', `version=1&reader=${READER}`, `reader=${READER}&most=5`, `version=1&reader=${READER}&most=41`, 'version=1&reader=x&most=5']) assert.equal((await get(env, `/api/state?kind=rooms&${q}`)).status, 400, q);
});

test('a home is handed out with its facts, its rooms as they were read and when, every ad of it, and its sums as they are kept', async () => {
  const { env, raw } = await made([{ id: 'p_g', box: '101', floor: 1, read: true }]);
  ad(raw, 'p_g', 2, 5, { terrace_faces: 'sw', garden_faces: 'n' });
  ad(raw, 'p_g', 3, 9, {}, 1);
  const [home] = (await todo(env)).rows;
  const { sun: its, listings, ...facts } = home!;
  assert.deepEqual(facts, { property_id: 'p_g', type: 'apartment', bedrooms: 2, living_m2: 85, box: '101', ads: 2, photos: 8, of: OF, reading: HOME }, 'counted over the ads that are there');
  assert.deepEqual(listings.map((l: any) => [l.key, l.source, l.gone, l.data.photos.length]), [['site-a:p_g.1', 'site-a', false, 3], ['site-a:p_g.2', 'site-a', false, 5], ['site-a:p_g.3', 'site-a', true, 9]]);
  assert.deepEqual(listings[0].data, { photos: ['https://img.test/1/1.jpg', 'https://img.test/1/2.jpg', 'https://img.test/1/3.jpg'], description: 'Mooi "appartement" \n met terras', build_year: 1968, floor: 1, terrace_faces: null, garden_faces: null });
  assert.deepEqual([listings[1].data.terrace_faces, listings[1].data.garden_faces], ['sw', 'n'], 'the fields its portal has for them (house/sun/orient.py in_fields)');
  const { building, top, back, x, y, lat, lon, sides } = FX.row;
  assert.deepEqual(its, { building, top, back, x, y, lat, lon, sides, plan: FX.plan });
});

test('a home comes back for another reader, another building or another reading of its rooms, and a day after a map was silent; not before, nor for an ad more', async () => {
  const { env, raw } = await made([{ id: 'p_g', read: true }]);
  const waits = async (q = {}) => (await todo(env, q)).waiting;
  assert.equal(await waits(), 1);
  await ok(env, [sidesRead(NOW, OF)]);
  assert.equal(await waits(), 0);
  assert.equal(await waits({ reader: 'ffffffffffff' }), 1, 'another reader');
  raw.exec(`UPDATE sun_read SET building = 'other'`);
  assert.equal(await waits(), 1, 'another building');
  await ok(env, [sidesRead(NOW, OF)]);
  ad(raw, 'p_g', 2, 9);
  assert.equal(await waits(), 0, 'an ad more: its rooms are read first');
  seedHome(raw, 'p_g', OF + 1);
  assert.equal(await waits(), 1, 'another reading of its rooms');
  await ok(env, [{ ...readOf(NOW), reader: 'aaaaaaaaaaaa' }]);
  assert.deepEqual([await waits({ reader: 'aaaaaaaaaaaa' }), await waits()], [0, 1], 'a run of before said it of the five rooms: done, for a run like it, and asked by this one');
  const look = (why: string, more = {}) => ({ property_id: 'p_g', read_at: NOW, reader: READER, building: FX.row.building, ads: 1, photos: 3, of: OF + 1, why, ...more });
  for (const why of ['answer', 'photos', 'refused']) { await ok(env, [look(why)]); assert.equal(await waits(), 0, why); }
  await ok(env, [look('maps', { error: 'aerial: 502' })]);
  assert.equal(await waits(), 0, 'asked just now');
  raw.exec(`UPDATE sun_read SET read_at = ${NOW - DAY}`);
  assert.equal(await waits(), 1, 'a day later');
});

test('homes whose photos do not come take one place in four, whatever they scored', async () => {
  const bad = [1, 2, 3, 4, 5].map((n) => ({ id: `p_bad${n}`, score: 95 - n })), good = [1, 2, 3, 4, 5].map((n) => ({ id: `p_new${n}`, score: 80 - n }));
  const { env, raw } = await made([...bad, ...good].map((h) => ({ ...h, read: true })));
  await ok(env, bad.map((b) => ({ property_id: b.id, read_at: NOW, reader: READER, building: FX.row.building, ads: 1, photos: 3, of: OF, why: 'maps' })));
  assert.deepEqual((await todo(env)).waiting, 5, 'not before a day');
  raw.exec(`UPDATE sun_read SET read_at = read_at - ${DAY}`);
  assert.deepEqual(ids(await todo(env)), ['p_new1', 'p_new2', 'p_new3', 'p_bad1', 'p_new4', 'p_new5', 'p_bad2', 'p_bad3', 'p_bad4', 'p_bad5']);
  assert.deepEqual(ids(await todo(env, { most: 5 })), ['p_new1', 'p_new2', 'p_new3', 'p_bad1', 'p_new4'], 'the same, whatever number is asked for');
});

test('while a person has pointed out another building, its photos wait for that building’s sides', async () => {
  const { env } = await made([{ id: 'p_g', read: true }]);
  await touch(env, { building: '999' });
  assert.equal((await todo(env)).waiting, 0, 'a reading of the old one would say nothing of it');
  await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [{ ...rowOf(NOW), asked: '999', building: '999', address_key: `${KEY}.0` }] });
  assert.deepEqual((await todo(env)).rows.map((r) => r.sun.building), ['999']);
});

test('what was read places the rooms, and the score and the dots follow in the same write', async () => {
  const { env, raw } = await made();
  const before = moved(raw), asked = kept(raw);
  assert.equal(asked.score, null);
  assert.deepEqual(await ok(env, [readOf(NOW)]), { ok: true, stored: 1, stale: [] });
  const s = await sun(env), now = kept(raw);
  assert.deepEqual(said(s), [['living', [STREET], 'photos'], ['terrace', [GARDEN], 'photos'], ['kitchen', [STREET], 'photos'], ['bedroom', [GARDEN], 'photos']]);
  assert.deepEqual([s.read!.left, s.read!.notes.terrace!.says, s.set], [{ terrace: 'differs' }, [225], null]);
  assert.deepEqual(s.standing.rooms.filter((r) => r.guess).map((r) => [r.id, r.left]), [['terrace', 'differs']], 'what it left open stands on its best guess, and is open still');
  assert.ok(now.score > 0 && now.score <= 100 && now.dots !== asked.dots, JSON.stringify(now));
  assert.equal(moved(raw), before + 1, 'the map draws its dots anew');
  // By a person's hand on the same walls it scores the same: who says it makes no difference.
  const by = await made();
  for (const [room, n] of [['living', STREET], ['kitchen', STREET], ['bedroom', GARDEN], ['terrace', GARDEN]] as Array<[Room, number]>) await touch(by.env, { room, side: wall(n), on: true });
  assert.deepEqual([kept(by.raw).score, kept(by.raw).say, kept(by.raw).dots], [now.score, now.say, now.dots]);
  assert.match(now.say, / in December, /, 'with its year in words, for the row of a list');
});

test('a score made from a reading stands until something of it changes: the run makes no score anew that is right', async () => {
  const { env, raw } = await made([{ id: 'p_g', box: '101' }]);
  const rescore = () => postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true });
  const marked = async () => { raw.exec(`UPDATE sun SET score = 1`); await rescore(); return kept(raw).score === 1; };
  await ok(env, [readOf(NOW)]);
  const { score } = kept(raw);
  assert.ok(await marked(), 'read');
  await touch(env, { room: 'living', side: wall(GARDEN), on: true });
  assert.ok(await marked(), 'read, and touched since');
  await touch(env, { undo: (await sun(env)).set!.at }, NOW + 5);
  assert.deepEqual([kept(raw).score, await marked()], [score, true], 'the touch taken back');
  raw.exec(`UPDATE sun_read SET at = at + 1`);
  await rescore();
  assert.equal(kept(raw).score, score, 'read since the score was made');
  raw.exec(`UPDATE sun SET score = 1, scored = '1' || substr(scored, 2)`);
  await rescore();
  assert.equal(kept(raw).score, score, 'made by older points');
  // New sums of the same building take the reading along.
  await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [{ ...rowOf(NOW), address_key: `${KEY}.0` }] });
  assert.equal(kept(raw).score, score);
});

test('a person’s word stands over what was read, a room at a time; what they take back is as the photos had it', async () => {
  const { env, raw } = await made([{ id: 'p_g', type: 'house' }]);
  assert.deepEqual(said(await sun(env)), [['garden', [GARDEN], 'map']]);
  await ok(env, [readOf(NOW, { rooms: { living: ['310s'], garden: ['40'] }, left: {}, notes: { living: readOf(NOW).notes.living, garden: { sides: ['40'], why: 'Photo 1.' } } })]);
  assert.deepEqual(said(await sun(env)), [['living', [STREET], 'photos'], ['garden', [SIDE], 'photos']], 'the photos stand over the map');
  let s = await touch(env, { room: 'living', side: wall(GARDEN), on: true }, NOW + 1);
  assert.deepEqual(said(s), [['living', [GARDEN, STREET].sort(), 'hand'], ['garden', [SIDE], 'photos']], 'a second wall is put to the one it was read on');
  s = await touch(env, { room: 'living', side: wall(STREET), on: false }, NOW + 2);
  assert.deepEqual(said(s)[0], ['living', [GARDEN], 'hand']);
  s = await touch(env, { room: 'living', side: wall(GARDEN), on: false }, NOW + 3);
  assert.deepEqual([said(s), s.rooms.living, kept(raw).score], [[['garden', [SIDE], 'photos']], [], null], 'off every wall it is not known, whatever the photos had');
  s = await touch(env, { room: 'garden', none: true }, NOW + 4);
  assert.deepEqual(said(s), [], 'nor is a garden there that a person says is not');
  s = await touch(env, { room: 'garden', none: false }, NOW + 5);
  assert.deepEqual(said(s), [['garden', [SIDE], 'photos']]);
  for (let at = NOW + 6; s.set; at++) s = await touch(env, { undo: s.set.at }, at);
  assert.deepEqual(said(s), [['living', [STREET], 'photos'], ['garden', [SIDE], 'photos']], 'all taken back');
  // Rooms set before anybody read the photos stay as they were set.
  await touch(env, { room: 'living', side: wall(SIDE), on: true }, NOW + 50);
  await touch(env, { room: 'living', side: wall(STREET), on: false }, NOW + 51);
  await ok(env, [readOf(NOW)]);
  assert.deepEqual(said(await sun(env)).slice(0, 2), [['living', [SIDE], 'hand'], ['terrace', [GARDEN], 'photos']]);
  assert.deepEqual(said(await sun(env)).find(([room]) => room === 'garden'), ['garden', [GARDEN], 'map']);
});

test('a reading is of one building: of another’s walls it says nothing, nor of a side that is not there', async () => {
  const { env, raw } = await made();
  await ok(env, [readOf(NOW)]);
  await touch(env, { building: '7000013' });
  await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [{ ...rowOf(NOW), address_key: `${KEY}.0`, asked: '7000013', building: '7000013' }] });
  const s = await sun(env);
  assert.deepEqual([s.sides.length, s.read, s.placed, kept(raw).score], [3, null, [], null]);
  await ok(env, [readOf(NOW, { building: '7000013', rooms: { living: ['225'], kitchen: ['130'] }, left: {} , notes: { living: { sides: ['225'], why: 'x' }, kitchen: { sides: ['130'], why: 'x' } } })]);
  assert.deepEqual(said(await sun(env)), [['kitchen', [GARDEN], 'photos']]);
});

test('a look that said nothing takes nothing away', async () => {
  const { env, raw } = await made();
  await ok(env, [{ property_id: 'p_g', read_at: NOW - 5, reader: READER, building: FX.row.building, ads: 1, photos: 3, why: 'answer' }]);
  assert.deepEqual([(await sun(env)).read, kept(raw).score], [null, null]);
  await ok(env, [readOf(NOW)]);
  const { score } = kept(raw), was = moved(raw);
  await ok(env, [{ property_id: 'p_g', read_at: NOW + 5, reader: 'ffffffffffff', building: FX.row.building, ads: 2, photos: 9, why: 'refused', error: 'too long' }]);
  assert.deepEqual([said(await sun(env)).length, kept(raw).score, moved(raw)], [4, score, was]);
  assert.deepEqual({ ...raw.prepare(`SELECT read_at, reader, ads, photos, why, error, at FROM sun_read`).get() }, { read_at: NOW + 5, reader: 'ffffffffffff', ads: 2, photos: 9, why: 'refused', error: 'too long', at: NOW });
  await ok(env, [readOf(NOW + 9)]);
  assert.deepEqual({ ...raw.prepare(`SELECT why, error, at FROM sun_read`).get() }, { why: null, error: null, at: NOW + 9 });
});

test('the floor: a person’s, the ad’s field, its words as they were read, the box number, and what its photos look like, in that order', async () => {
  const floor = async (home: object, floor_: number | null, from: string | null) => {
    const { env } = await made([{ id: 'p_g', ...home }]);
    await ok(env, [readOf(NOW, { floor: floor_, floor_from: from })]);
    return (await sun(env)).floor;
  };
  assert.deepEqual(await floor({ floor: 2 }, 1, 'ad'), { floor: 2, from: 'ad' });
  assert.deepEqual(await floor({ box: '101' }, 2, 'ad'), { floor: 2, from: 'ad' });
  assert.deepEqual(await floor({ box: '101' }, 2, 'photos'), { floor: 1, from: 'box' });
  assert.deepEqual(await floor({}, 2, 'plan'), { floor: 2, from: 'photos' });
  assert.deepEqual(await floor({}, null, null), { floor: null, from: null });
  assert.deepEqual(await floor({ floor: 0 }, 2, 'ad'), { floor: 2, from: 'ad' }, 'a 0 the ad’s own words deny');
  assert.deepEqual(await floor({}, FX.row.top + 1, 'ad'), { floor: FX.row.top, from: 'ad', ad: FX.row.top + 1 }, 'just above the highest its building is counted to');
  assert.deepEqual(await floor({}, 30, 'ad'), { floor: null, from: null, ad: 30 });
  assert.deepEqual(await floor({ type: 'house' }, 1, 'ad'), { floor: null, from: null });
  // The score is of that floor.
  const [low, high] = [await made(), await made()];
  await ok(low.env, [readOf(NOW, { floor: 1, floor_from: 'ad' })]);
  await ok(high.env, [readOf(NOW, { floor: FX.row.top, floor_from: 'ad' })]);
  assert.notEqual(kept(low.raw).dots, kept(high.raw).dots);
});

test('a floor that an earlier look read stays where the next one cannot tell, as long as it is the same building', async () => {
  const { env, raw } = await made(), floorOf = () => { const r = raw.prepare('SELECT floor, floor_from FROM sun_read').get() as Record<string, unknown>; return [r.floor, r.floor_from]; };
  await ok(env, [readOf(NOW - 1000, { floor: 3, floor_from: 'ad' })]);
  await ok(env, [readOf(NOW, { floor: null, floor_from: null })]);
  assert.deepEqual(floorOf(), [3, 'ad']);
  await ok(env, [readOf(NOW + 1, { floor: 2, floor_from: 'photos' })]);
  assert.deepEqual(floorOf(), [2, 'photos'], 'one that can tell counts');
  raw.exec(`UPDATE sun_read SET outline = 'another'`);
  await ok(env, [readOf(NOW + 2, { floor: null, floor_from: null })]);
  assert.deepEqual(floorOf(), [null, null], 'of another building');
});

test('a floor that comes later never hides the side a person chose: not the photos’, nor the ad’s', async () => {
  const { env, raw } = await made(), floorSays = { rooms: {}, left: {}, notes: {}, floor: 1, floor_from: 'photos' };
  raw.prepare(`UPDATE sun SET sides = ?, top = 4`).run(JSON.stringify(STEPPED));
  await touch(env, { floor: 3 });
  const chosen = await touch(env, { room: 'living', side: keyOf(STEPPED[SIDE]!), on: true }, NOW + 1), { score } = kept(raw);
  assert.deepEqual([said(chosen), typeof score], [[['living', [SIDE], 'hand']], 'number']);
  await ok(env, [readOf(NOW, floorSays)]);
  assert.deepEqual((await sun(env)).floor, { floor: 3, from: 'hand' }, 'nor the floor they set');
  // Its lowest free side is two floors up, and nobody set a floor: what is chosen on the one shown stays chosen.
  const high = STEPPED.map((q) => ({ ...q, walls: q.walls.map((w) => [...w.slice(0, 4), 3]) })) as Side[], m = await made();
  m.raw.prepare(`UPDATE sun SET sides = ?, top = 4`).run(JSON.stringify(high));
  await touch(m.env, { room: 'living', side: keyOf(high[SIDE]!), on: true });
  const before = kept(m.raw).score;
  await ok(m.env, [readOf(NOW, floorSays)]);
  const s = await sun(m.env);
  assert.deepEqual([said(s), s.shown, s.floor], [[['living', [SIDE], 'hand']], 3, { floor: null, from: null, not: { floor: 1, from: 'photos' } }]);
  assert.equal(kept(m.raw).score, before, 'and the lists say the same');
  m.raw.exec(`UPDATE listings SET data = json_set(data, '$.floor', 1)`);
  assert.deepEqual((await sun(m.env)).floor.not, { floor: 1, from: 'ad' });
  await postAsIs(m.env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true });
  assert.equal(kept(m.raw).score, before);
});

test('where the photos suggest another side for the garden, the map’s guess does not stand', async () => {
  const { env } = await made([{ id: 'p_g', type: 'house' }]), garden = (sides: string[]) => readOf(NOW, { rooms: {}, left: { garden: 'differs' }, notes: { garden: { ...readOf(NOW).notes.terrace, sides } } });
  assert.deepEqual(said(await sun(env)), [['garden', [GARDEN], 'map']]);
  await ok(env, [garden(['40'])]);
  assert.deepEqual([said(await sun(env)), (await sun(env)).standing.rooms.find((r) => r.id === 'garden')!.guess], [[['garden', [SIDE], 'photos']], true], 'two witnesses, two sides: what is seen is the best guess, and a person says which');
  await ok(env, [garden(['40', '130'])]);
  assert.deepEqual(said(await sun(env)), [['garden', [GARDEN], 'map']], 'its side is one of theirs');
  await ok(env, [readOf(NOW, { rooms: {}, left: { garden: 'missing' }, notes: { garden: { says: [], why: 'No photo shows it.' } } })]);
  assert.deepEqual(said(await sun(env)), [['garden', [GARDEN], 'map']], 'nor do photos that show nothing take it away');
});

test('a touch and a reading that cross each other: the lists have the person’s word, and both once the touch is the later', async () => {
  const at = async (first: 'touch' | 'reading') => {
    const { env, raw, between } = await made(), living = { room: 'living' as Room, side: wall(GARDEN), on: true };
    if (first === 'touch') {      // the batch has read the home, the touch lands, the batch is written
      between(/INSERT INTO sun_read/, async () => { await touch(env, living); });
      await ok(env, [readOf(NOW)]);
    } else {
      between(/INSERT INTO sun_set/, async () => { await ok(env, [readOf(NOW)]); });
      await touch(env, living);
    }
    const stale = kept(raw).score;
    await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true });
    return { stale, right: kept(raw).score, said: said(await sun(env)) };
  };
  const alone = await made();
  await touch(alone.env, { room: 'living', side: wall(GARDEN), on: true });
  const over = await at('touch'), under = await at('reading');
  assert.equal(over.stale, kept(alone.raw).score, 'the touch’s own score, not one that knows nothing of it');
  assert.equal(under.stale, under.right, 'made again from both, at once');
  assert.deepEqual([over.right, over.said], [under.right, under.said]);
});

test('two flats joined, read as one and taken apart: the one that stays is read anew, the other as it was before', async () => {
  const { env, raw } = await made([{ id: 'p_a', address_key: '2800|voorbeeldstraat|12|101', box: '101' }, { id: 'p_b', photos: 9, address_key: '2800|voorbeeldstraat|12|' }]);
  const both = (id: string, over: object = {}) => readOf(NOW - 5000, { property_id: id, photos: id === 'p_a' ? 3 : 9, ...over });
  await ok(env, [both('p_a'), both('p_b')]);
  seedHome(raw, 'p_b', NOW - 5000, HOME);
  const j = await post(env, '/api/ingest', { contract: 2, run: { id: 'r_1', kind: 'normal', started: NOW - 1000 }, merges: [{ from: 'p_b', into: 'p_a', rule: 'photos' }] });
  assert.equal(j.status, 200, await j.clone().text());
  await ok(env, [both('p_a', { ads: 2, photos: 12, read_at: Date.now() + 1000, rooms: { living: ['130'] }, left: {}, notes: { living: readOf(1).notes.bedroom } })]);
  assert.deepEqual(said(await sun(env, 'p_a')), [['living', [GARDEN], 'photos']]);
  seedHome(raw, 'p_a', Date.now() + 1000);
  const shown = raw.prepare(`SELECT key FROM listings WHERE property_id = 'p_a' ORDER BY key`).all().map((l: any) => l.key);
  await separateAd(env, 'p_a', 'site-a:p_b.1', NOW, { shown });
  assert.deepEqual(said(await sun(env, 'p_a')), [], 'its own photos may never have shown that');
  assert.deepEqual([(await sun(env, 'p_a')).standing.read, (await sun(env, 'p_b')).standing.read], ['soon', 'yes'], 'nor its rooms; the other keeps what was read of it alone');
  assert.deepEqual((await sun(env, 'p_b')).standing.rooms.filter((r) => r.by === 'photos').map((r) => [r.id, r.sides]), [['r1', [STREET]], ['r5', [GARDEN]], ['r2', [GARDEN]]], 'read before they were one');
});

test('only the run that holds the lease writes, a batch whole or not at all', async () => {
  const { env, raw } = await made([{ id: 'p_g' }, { id: 'p_h' }]);
  assert.equal((await postAsIs(env, '/api/rooms', { contract: 2, run: 'r_other', rows: [readOf(NOW)] })).status, 409);
  assert.equal((await postAsIs(env, '/api/rooms', { contract: 1, run: 'r_1', rows: [readOf(NOW)] })).status, 400);
  assert.equal((await postAsIs(env, '/api/rooms', { contract: 2, run: 'r_1', rows: [readOf(NOW)] }, '')).status, 401);
  assert.equal((await get(env, '/api/rooms')).status, 405);
  assert.equal((await send(env, [readOf(NOW)], { more: 1 })).status, 400);
  assert.equal((await send(env, [readOf(NOW), readOf(NOW, { property_id: 'p_h', floor: 99 })])).status, 400);
  assert.equal((await send(env, [readOf(NOW), readOf(NOW)])).status, 400, 'a home twice');
  assert.equal((await send(env, Array.from({ length: 9 }, (_, i) => readOf(NOW, { property_id: `p_${i}` })))).status, 400, 'too many');
  raw.exec(`UPDATE runs SET lease_until = ${NOW - 1}`);
  assert.equal((await send(env, [readOf(NOW)])).status, 409, 'a lease that ran out');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM sun_read`).get()!.n, 0);
  raw.exec(`UPDATE runs SET lease_until = ${NOW + DAY}`);
  assert.deepEqual(await ok(env, [readOf(NOW, { property_id: 'p_nobody' }), readOf(NOW)]), { ok: true, stored: 2, stale: [] }, 'one that was joined to another since is passed over');
  assert.deepEqual(raw.prepare(`SELECT property_id FROM sun_read`).all().map((r: any) => r.property_id), ['p_g']);
});

test('a malformed row is refused, naming the row and the field', async () => {
  const { env } = await made(), living = readOf(NOW).notes.living, note = (more: object) => ({ rooms: { living: ['310s'] }, left: {}, notes: { living: { ...living, ...more } } });
  const bad: Array<[string, Record<string, unknown>]> = [
    ['property_id', { property_id: 'p g' }], ['read_at', { read_at: NOW + DAY }], ['reader', { reader: 'v1' }], ['building', { building: '' }], ['ads', { ads: -1 }], ['photos', { photos: 1.5 }], ['stray', { stray: 1 }],
    ['why', { why: 'tired' }], ['rooms', { why: 'answer' }], ['error', { error: 'x'.repeat(301) }],
    ['rooms', { rooms: null }], ['rooms', { rooms: { attic: ['130'] } }], ['rooms', { rooms: { living: [] } }], ['rooms', { rooms: { living: ['south'] } }], ['rooms', { rooms: { living: ['130', '130'] } }],
    ['left', { left: { living: 'unsure' } }], ['left', { left: { terrace: 'lost' } }], ['left', { left: null }],
    ['notes', { notes: {} }], ['notes', { notes: { ...readOf(NOW).notes, garden: living } }], ['notes', note({ why: '' })], ['notes', note({ why: 'x'.repeat(401) })], ['notes', note({ sides: ['x'] })],
    ['notes', note({ ad: 'maybe' })], ['notes', note({ says: [360] })], ['notes', note({ sure: 101 })], ['notes', note({ how: 'guess' })], ['notes', note({ named: 'x'.repeat(161) })],
    ['notes', note({ photos: [2] })], ['notes', note({ photos: [[2, 'http://img.test/2.jpg']] })], ['notes', note({ photos: [[2, 'javascript:alert(1)']] })], ['notes', note({ photos: Array.from({ length: 5 }, (_, i) => [i + 1, 'https://img.test/1.jpg']) })],
    ['floor', { floor: 61, floor_from: 'ad' }], ['floor_from', { floor: 2 }], ['floor_from', { floor: 2, floor_from: 'guess' }],
  ];
  for (const [field, change] of bad) {
    const res = await send(env, [{ ...readOf(NOW), ...change }]), words = (await res.json() as { error: string }).error;
    assert.equal(res.status, 400, `${field}: ${JSON.stringify(change).slice(0, 80)}`);
    assert.match(words, new RegExp(`^rooms 1 \\(.*\\): "${field}" `), JSON.stringify(change).slice(0, 80));
  }
  assert.equal((await send(env, 'x' as never)).status, 400);
  // What a page has no use for is not kept.
  await ok(env, [readOf(NOW, note({ quote: 'zonnig' }))]);
  assert.deepEqual(Object.keys((await sun(env)).read!.notes.living!).sort(), ['ad', 'how', 'named', 'photos', 'says', 'sides', 'sure', 'why']);
});

test('homes joined: the one that stays is as its own photos were read, until its rooms are read with the ads that came to it', async () => {
  const { env, raw } = await made([{ id: 'p_g', read: true }, { id: 'p_h', box: '102', read: true }]);
  await ok(env, [sidesRead(NOW, OF), sidesRead(NOW, OF, { property_id: 'p_h', rooms: { r1: ['310s'], r2: ['130'] } })]);
  raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'; UPDATE listings SET property_id = 'p_g' WHERE property_id = 'p_h'; DELETE FROM verdicts WHERE property_id = 'p_h'`);
  assert.deepEqual([rooms(await sun(env)).r1!.sides, (await todo(env)).waiting], [[GARDEN], 0]);
  const waits = async () => ((await (await get(env, '/api/state?kind=readings&reader=000000000001&most=5')).json()) as { rows: Array<{ property_id: string }> }).rows.map((r) => r.property_id);
  assert.deepEqual(await waits(), ['p_g'], 'its rooms are read anew');
});

test('a home gone for long keeps no reading, as it keeps no sun', async () => {
  const { env, raw } = await made();
  await ok(env, [readOf(NOW)]);
  raw.exec(`UPDATE properties SET status = 'gone', last_seen = ${NOW - 61 * DAY}`);
  await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true });
  assert.deepEqual([raw.prepare(`SELECT COUNT(*) AS n FROM sun_read`).get()!.n, raw.prepare(`SELECT COUNT(*) AS n FROM sun`).get()!.n], [0, 0]);
});

test('the run is told that the site knows the step', async () => {
  const { env } = testDb(), start = await post(env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 });
  assert.equal((await start.json() as { steps: string[] }).steps.at(-1), 'rooms');
  assert.ok(K.MANY > 0);
});

// ---------------------------------------------------------------- by the rooms of a reading

const rooms = (s: Sun) => Object.fromEntries(s.standing.rooms.map((r) => [r.id, r]));
const row = (raw: any) => raw.prepare(`SELECT * FROM sun_read WHERE property_id = 'p_g'`).get() as Record<string, any>;

test('each room of the reading stands where its photos show it, and the score is made of them', async () => {
  const { env, raw } = await made([{ id: 'p_g', read: true }]);
  assert.deepEqual(await ok(env, [sidesRead(NOW, OF)]), { ok: true, stored: 1, stale: [] });
  const s = await sun(env), its = rooms(s);
  assert.deepEqual(s.standing.rooms.map((r) => [r.id, r.sides, r.by, r.left]), [['r1', [GARDEN], 'photos', null], ['r5', [GARDEN], 'photos', 'unsure'], ['r2', [STREET], 'photos', null], ['r3', [], null, 'missing'], ['r4', [], null, null]]);
  assert.deepEqual(s.standing.rooms.filter((r) => r.guess).map((r) => r.id), ['r5'], 'the terrace it is not certain of stands on its best guess');
  assert.deepEqual([its.r1!.note!.photos.map((p) => p[0]), its.r1!.note!.why], [[1, 2], 'Photo 1 looks out over the gardens behind the house, and photo 2 shows the same window.']);
  assert.deepEqual([its.r5!.suggested, its.r2!.ad], [[GARDEN], [STREET]], 'what its photos suggest, and what its ad says');
  assert.deepEqual(s.looks, { '40': 'Houses, 7 m', [wall(GARDEN)]: 'Gardens, then houses', [wall(STREET)]: 'The street' });
  assert.ok(kept(raw).score > 0);
  // The code of before finds the same of its five rooms, with the photos' addresses.
  const five = row(raw), notes = JSON.parse(five.notes);
  assert.deepEqual([JSON.parse(five.rooms), JSON.parse(five.left_open)], [{ living: ['130'], kitchen: ['130'], bedroom: ['310s'] }, { terrace: 'unsure' }]);
  assert.deepEqual([notes.living.photos, notes.bedroom.photos], [[[1, 'https://img.test/1/1.jpg'], [2, 'https://img.test/1/2.jpg']], [[6, 'https://img.test/1/6.jpg']]]);
  assert.deepEqual([five.looked_of, JSON.parse(five.by_room).of, Object.keys(JSON.parse(five.by_room).were)], [OF, OF, ['r1', 'r2', 'r3', 'r5']], 'a bathroom is asked no side');
});

test('a room the next look cannot tell keeps the side it had, and the page knows that; one whose ad says otherwise, and one in another building, does not', async () => {
  const open = (left: string) => ({ rooms: { r2: ['310s'] }, left: { r1: left, r3: 'missing', r5: 'unsure' }, notes: { ...sidesRead(1, 1).notes, r1: { sides: ['310s'], sure: 40, photos: [2], why: 'Photo 2 is dark.' } } });
  const { env, raw } = await made([{ id: 'p_g', read: true }]);
  await ok(env, [sidesRead(NOW - 5, OF)]);
  const { score } = kept(raw);
  await ok(env, [sidesRead(NOW, OF, open('unsure'))]);
  let r1 = rooms(await sun(env)).r1!;
  assert.deepEqual([r1.sides, r1.by, r1.before, r1.left, r1.note!.why, kept(raw).score], [[GARDEN], 'photos', true, null, sidesRead(1, 1).notes.r1!.why, score]);
  await ok(env, [sidesRead(NOW + 1, OF, open('unsure'))]);
  assert.deepEqual([rooms(await sun(env)).r1!.sides, rooms(await sun(env)).r1!.before], [[GARDEN], true], 'and the look after that');
  await ok(env, [sidesRead(NOW + 2, OF, open('differs'))]);
  r1 = rooms(await sun(env)).r1!;
  assert.deepEqual([r1.sides, r1.guess, r1.left, r1.suggested, kept(raw).score !== null], [[STREET], true, 'differs', [STREET], true], 'it is on the side its photos show now, as a guess');
  await ok(env, [sidesRead(NOW + 3, OF), ]);
  await ok(env, [sidesRead(NOW + 4, OF, { building: 'other', ...open('unsure') })]);
  await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [{ ...rowOf(NOW), address_key: `${KEY}.0`, building: 'other' }] });
  r1 = rooms(await sun(env)).r1!;
  assert.deepEqual([r1.sides, r1.guess, r1.before, r1.left], [[STREET], true, false, 'unsure'], 'other walls: what it was on before is gone, and the last look’s guess is all there is');
});

test('what was read of the five rooms goes to the rooms of the reading, and stays where the first look by rooms cannot tell', async () => {
  const { env, raw } = await made([{ id: 'p_g' }]), five = readOf(NOW - 10, { rooms: { living: ['130'], bedroom: ['310s'] }, left: { terrace: 'differs', kitchen: 'missing' } });
  // The bedroom was seen in the photo that is of the second one.
  const its = { ...five, notes: { ...five.notes, bedroom: { ...five.notes.bedroom, photos: [[3, 'https://img.test/1/7.jpg']] } } };
  await ok(env, [its]);
  const two = { ...HOME, rooms: HOME.rooms.map((r) => (r.id === 'r3' ? { ...r, from: 'photos' } : r)), photos: [...HOME.photos, { ...HOME.photos[2]!, n: 7, in: 'r3', print: printOf(7), url: 'https://img.test/1/7.jpg' }], all: 7 };
  seedHome(raw, 'p_g', OF, two);
  assert.deepEqual((await sun(env)).standing.rooms.map((r) => [r.id, r.sides]), [['r1', [GARDEN]], ['r5', [GARDEN]], ['r2', []], ['r3', [STREET]], ['r4', []]]);
  const said = sidesRead(NOW, OF, { rooms: { r2: ['130'] }, left: { r1: 'unsure', r3: 'missing', r5: 'differs' } });
  await ok(env, [said]);
  assert.deepEqual((await sun(env)).standing.rooms.map((r) => [r.id, r.sides, r.before]), [['r1', [GARDEN], true], ['r5', [GARDEN], false], ['r2', [GARDEN], false], ['r3', [STREET], true], ['r4', [], false]]);
  // Its photo turned out to be of another flat: what was seen in it is no evidence.
  const other = await made([{ id: 'p_g' }]);
  await ok(other.env, [its]);
  seedHome(other.raw, 'p_g', OF, { ...two, shows: 'several homes', rooms: HOME.rooms, photos: two.photos.map((p) => (p.n === 7 ? { ...p, in: 'elsewhere', of: 'another' } : p)) });
  await ok(other.env, [said]);
  assert.deepEqual(rooms(await sun(other.env)).r3!.sides, []);
});

test('a look at a reading that is not there any more is stale: it is not stored, the others are, and the run holds its lease', async () => {
  const { env, raw } = await made([{ id: 'p_g', read: true }, { id: 'p_h', read: true }, { id: 'p_i' }]);
  const at = (id: string, of = OF) => sidesRead(NOW, of, { property_id: id }), why = { property_id: 'p_g', read_at: NOW, reader: READER, building: FX.row.building, ads: 1, photos: 3, of: OF - 1, why: 'answer' };
  assert.deepEqual(await ok(env, [at('p_g', OF - 1), at('p_h'), at('p_i'), at('p_nobody')]), { ok: true, stored: 1, stale: ['p_g', 'p_i', 'p_nobody'] });
  assert.deepEqual(await ok(env, [why]), { ok: true, stored: 0, stale: ['p_g'] }, 'one that said nothing, too');
  assert.deepEqual(raw.prepare(`SELECT property_id FROM sun_read`).all().map((r: any) => r.property_id), ['p_h']);
});

test('a malformed row by rooms is refused, naming the row and the field', async () => {
  const { env, raw } = await made([{ id: 'p_g', read: true }]), its = sidesRead(NOW, OF), note = (more: object) => ({ notes: { ...its.notes, r1: { ...its.notes.r1, ...more } } });
  const bad: Array<[string, Record<string, unknown>]> = [
    ['of', { of: 5 }], ['of', { of: '1' }], ['rooms', { rooms: { ...its.rooms, living: ['130'] } }], ['rooms', { rooms: { ...its.rooms, r4: ['130'] }, notes: { ...its.notes, r4: its.notes.r1 } }],
    ['rooms', { rooms: { r1: ['130'] }, notes: { r1: its.notes.r1, r3: its.notes.r3, r5: its.notes.r5 } }], ['rooms', { rooms: { ...its.rooms, r9: ['130'] }, notes: { ...its.notes, r9: its.notes.r1 } }],
    ['notes', note({ photos: [[1, 'https://img.test/1/1.jpg']] })], ['notes', note({ photos: [7] })], ['notes', note({ photos: [1, 2, 3, 4, 5] })],
    ['looks', { looks: { 130: 'x'.repeat(41) } }], ['looks', { looks: { south: 'The street' } }], ['looks', { looks: { 130: 'The \u202estreet' } }], ['looks', { looks: [] }], ['looks', { why: 'answer', rooms: null, left: null, notes: null }],
  ];
  for (const [field, change] of bad) {
    const res = await send(env, [{ ...its, ...change }]), words = (await res.json() as { error: string }).error;
    assert.equal(res.status, 400, `${field}: ${JSON.stringify(change).slice(0, 80)}`);
    assert.match(words, new RegExp(`^rooms 1 \\(p_g\\): "${field}" `), JSON.stringify(change).slice(0, 80));
  }
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM sun_read`).get()!.n, 0);
  assert.equal((await send(env, [{ ...readOf(NOW), looks: {} }])).status, 400, 'nor is a word on the sides part of a row of before');
});
