// The rooms of a home as they were read once from its photos and its words: which homes are handed out, what is stored and refused, and what a reading changes for
// what a person or an earlier look said. On real SQL, with the home of lib/sun-fixture.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, postAsIs, testDb } from './lib/testdb.ts';
import { keyOf, saveTouch, sunOf, type Sun } from './lib/sun.ts';
import { EDITION, FX, GARDEN, HOME, homeRead, KEY, printOf, rowOf, sidesRead, STREET } from './lib/sun-fixture.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

const NOW = Date.now(), DAY = 86_400_000;
const photos = (n: number, ad = 1) => Array.from({ length: n }, (_, i) => `https://img.test/${ad}/${i + 1}.jpg`);

/** Homes, each with an ad of six photos and the score it was given, and a run that holds the lease. Without an address, unless one is asked for (`key`). */
async function made(homes: Array<Record<string, unknown>> = [{ id: 'p_g', key: KEY }]) {
  const m = testDb();
  m.raw.exec(`INSERT INTO inputs (hash, json, at) VALUES ('h', '{}', 1)`);
  assert.equal((await post(m.env, '/api/run/start', { id: 'r_1', kind: 'normal', started: NOW - 1000 })).status, 200);
  for (const h of homes) {
    const p = { box: null, status: 'for_sale', merged_into: null, key: null, first_seen: 1, score: 80, photos: 6, ...h }, [street, number] = p.key ? ['Voorbeeldstraat', '12'] : [null, null];
    m.raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, living_m2, status, merged_into, address_key, first_seen, last_seen) VALUES (?, '2800', ?, ?, ?, 'apartment', 2, 85, ?, ?, ?, ?, ?)`)
      .run(...[p.id, street, number, p.box, p.status, p.merged_into, p.key, p.first_seen, NOW] as never[]);
    ad(m.raw, String(p.id), 1, photos(Number(p.photos)), p.status === 'gone' ? 1 : 0);
    if (p.score !== null) m.raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, judge_version, tier, score, why, models, input_hash, current, stage, at) VALUES (?, ?, 'r_1', 'v', 'maybe', ?, 'w', 'm', 'h', 1, 'assess', 1)`).run(...[`${p.id}:r_1:assess`, p.id, p.score] as never[]);
    if (p.key) assert.equal((await postAsIs(m.env, '/api/sun', { contract: 2, run: 'r_1', rows: [{ ...rowOf(NOW - 60_000), property_id: p.id, address_key: p.key }] })).status, 200);
  }
  return m;
}
function ad(raw: any, home: string, n: number, its: string[], gone = 0) {
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, gone, missed_runs, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, 'https://x.test', ?, 'h', 'h', ?, 3, ?, 1)`)
    .run(`site-a:${home}.${n}`, home, `${home}.${n}`, JSON.stringify({ photos: its, description: 'Mooi "appartement" \n met terras', build_year: 1968, floor: 1, price: 1 }), gone, n);
}
const setPhotos = (raw: any, key: string, its: string[]) => raw.prepare(`UPDATE listings SET data = json_set(data, '$.photos', json(?)) WHERE key = ?`).run(JSON.stringify(its), key);
const send = (env: any, rows: unknown[], more: object = {}) => postAsIs(env, '/api/readings', { contract: 2, run: 'r_1', rows, ...more });
const ok = async (env: any, rows: unknown[]) => { const r = await send(env, rows); assert.equal(r.status, 200, await r.clone().text()); return r.json(); };
const todo = async (env: any, { reader = EDITION, most = 10 } = {}) => {
  const r = await get(env, `/api/state?kind=readings&reader=${reader}&most=${most}`);
  assert.equal(r.status, 200, await r.clone().text());
  return (await r.json()) as { waiting: number; rows: Array<Record<string, any>> };
};
const ids = (t: { rows: Array<Record<string, any>> }) => t.rows.map((r) => r.property_id);
const sun = async (env: any, id = 'p_g') => (await sunOf(env, id, null))!;
const row = (raw: any, id = 'p_g') => raw.prepare(`SELECT * FROM home_reads WHERE property_id = ?`).get(id) as Record<string, any>;
const rooms = (s: Sun) => Object.fromEntries(s.standing.rooms.map((r) => [r.id, r]));

test('what is to be read: homes worth opening that have a photo, whether anybody knows their address or not, the shortlist first, then the best, of equals the newest', async () => {
  const { env, raw } = await made([
    { id: 'p_good', score: 70 }, { id: 'p_best', score: 91, key: KEY }, { id: 'p_newer', score: 70, first_seen: 9 }, { id: 'p_low', score: 64 }, { id: 'p_none', score: null },
    { id: 'p_saved', score: 40 }, { id: 'p_opened', score: null }, { id: 'p_under', score: null }, { id: 'p_gone', score: 90, status: 'gone' }, { id: 'p_blind', score: 90, photos: 0 }]);
  raw.prepare(`INSERT INTO steps (hunt_id, property_id, step, person_id, at) VALUES (?, 'p_saved', 'visiting', ?, 1)`).run(OWNER_HUNT, OWNER);
  raw.exec(`INSERT INTO properties (id, merged_into, first_seen, last_seen) VALUES ('p_old', 'p_under', 1, 1)`);
  for (const id of ['p_opened', 'p_opened', 'p_old', 'p_best']) raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (1, ?, 'page')`).run(id);
  const got = await todo(env), two = await todo(env, { most: 2 });
  assert.deepEqual([ids(got), got.waiting], [['p_saved', 'p_best', 'p_newer', 'p_good', 'p_opened', 'p_under'], 6]);
  assert.deepEqual([ids(two), two.waiting], [['p_saved', 'p_best'], 6]);
  assert.deepEqual(await todo(env, { most: 0 }), { waiting: 6, rows: [] });
  for (const q of ['most=5', `reader=${EDITION}`, `reader=${EDITION}&most=41`, 'reader=x&most=5']) assert.equal((await get(env, `/api/state?kind=readings&${q}`)).status, 400, q);
});

test('a judge\'s home comes with what was read of its photos where that is asked for, and with nothing new where it is not', async () => {
  const { env, raw } = await made();
  const home = async (more = '') => (await (await get(env, `/api/state?kind=home&id=p_g&hunt=${OWNER_HUNT}${more}`)).json()) as Record<string, any>;
  assert.equal((await home('&reading=1')).reading, null, 'never read');
  await ok(env, [{ ...homeRead(NOW), why: undefined, error: undefined, same: undefined }]);
  const { reading, ...rest } = await home('&reading=1');
  assert.deepEqual(reading, { at: NOW, ads: { 'site-a:p_g.1': 6 }, reading: HOME });
  assert.deepEqual(rest, await home(), 'word for word what the run of before gets');
  raw.exec(`UPDATE home_reads SET why = 'portal', ads = '{"site-a:p_g.1":9}'`);
  assert.equal((await home('&reading=1')).reading, null, 'its photos are others by now, and nobody could look at them yet');
});

test('a home is handed out with its facts and every ad, gone ones too; and once read, with the prints its photos had then', async () => {
  const { env, raw } = await made([{ id: 'p_g', box: '101' }]);
  ad(raw, 'p_g', 2, photos(2, 2), 1);
  const [home] = (await todo(env)).rows, { listings, ...facts } = home!;
  assert.deepEqual(facts, { property_id: 'p_g', type: 'apartment', bedrooms: 2, living_m2: 85, box: '101', prints: null });
  assert.deepEqual(listings.map((l: any) => [l.key, l.source, l.gone, l.data.photos.length]), [['site-a:p_g.1', 'site-a', false, 6], ['site-a:p_g.2', 'site-a', true, 2]]);
  const said = { photos: photos(6), description: 'Mooi "appartement" \n met terras', build_year: 1968, floor: 1, terrace: null, terrace_m2: null, balcony: null, garden: null, garden_m2: null };
  assert.deepEqual(listings[0].data, said);
  raw.prepare(`UPDATE listings SET data = json_set(data, '$.terrace', json('true'), '$.terrace_m2', 10, '$.garden', json('false')) WHERE key = 'site-a:p_g.1'`).run();
  assert.deepEqual((await todo(env)).rows[0]!.listings[0].data, { ...said, terrace: 1, terrace_m2: 10, garden: 0 }, 'and with what the fields of an ad say of its outdoor space');
  await ok(env, [homeRead(NOW)]);
  ad(raw, 'p_g', 3, photos(1, 3));
  assert.deepEqual((await todo(env)).rows[0]!.prints, [1, 2, 3, 4, 5, 6].map((n) => [n, printOf(n)]));
  assert.equal((await todo(env, { reader: 'ffffffffffff' })).rows[0]!.prints, null, 'another edition looks for itself');
  await ok(env, [homeRead(NOW, { reading: null, why: 'portal' })]);
  raw.exec(`UPDATE home_reads SET read_at = ${NOW - DAY}`);
  assert.equal((await todo(env)).rows[0]!.prints, null, 'nor does one go by a reading after a look that failed: it may be of an edition before');
});

test('a home comes back for another edition, an ad that was not there, another number of photos, and a day after its portal was silent; not for an ad that has none, nor for one that is gone', async () => {
  const { env, raw } = await made();
  const waits = async (q = {}) => (await todo(env, q)).waiting, two = { 'site-a:p_g.1': 6, 'site-a:p_g.2': 2 };
  await ok(env, [homeRead(NOW)]);
  assert.deepEqual([await waits(), await waits({ reader: 'ffffffffffff' })], [0, 1]);
  ad(raw, 'p_g', 2, []);
  assert.equal(await waits(), 0, 'an ad without a photo');
  setPhotos(raw, 'site-a:p_g.2', photos(2, 2));
  assert.equal(await waits(), 1, 'it has photos now');
  await ok(env, [homeRead(NOW, { ads: two })]);
  assert.equal(await waits(), 0);
  setPhotos(raw, 'site-a:p_g.2', photos(1, 2));
  assert.equal(await waits(), 1, 'a photo less');
  raw.exec(`UPDATE listings SET gone = 1 WHERE key = 'site-a:p_g.2'`);
  assert.equal(await waits(), 0);
  for (const why of ['answer', 'photos', 'refused']) { await ok(env, [homeRead(NOW, { why, reading: null, trace: null })]); assert.equal(await waits(), 0, why); }
  await ok(env, [homeRead(NOW, { why: 'portal', error: 'site-a: 503', reading: null })]);
  assert.equal(await waits(), 0, 'asked just now');
  raw.exec(`UPDATE home_reads SET read_at = ${NOW - DAY}`);
  assert.equal(await waits(), 1, 'a day later');
});

test('homes whose photos do not come take one place in four, whatever they scored', async () => {
  const bad = [1, 2, 3, 4, 5].map((n) => ({ id: `p_bad${n}`, score: 95 - n })), good = [1, 2, 3, 4, 5].map((n) => ({ id: `p_new${n}`, score: 80 - n }));
  const { env, raw } = await made([...bad, ...good]);
  await ok(env, bad.map((b) => homeRead(NOW, { property_id: b.id, ads: { [`site-a:${b.id}.1`]: 6 }, why: 'portal', reading: null })));
  assert.equal((await todo(env)).waiting, 5);
  raw.exec(`UPDATE home_reads SET read_at = read_at - ${DAY}`);
  assert.deepEqual(ids(await todo(env)), ['p_new1', 'p_new2', 'p_new3', 'p_bad1', 'p_new4', 'p_new5', 'p_bad2', 'p_bad3', 'p_bad4', 'p_bad5']);
});

test('a reading is kept whole, and the page has the home’s own rooms with their photos', async () => {
  const { env, raw } = await made();
  assert.equal((await sun(env)).standing.read, 'soon');
  assert.deepEqual(await ok(env, [homeRead(NOW)]), { ok: true, stored: 1, stale: [] });
  const s = await sun(env), its = row(raw);
  assert.deepEqual([its.at, its.reader, JSON.parse(its.ads), JSON.parse(its.trace), JSON.parse(its.reading)], [NOW, EDITION, { 'site-a:p_g.1': 6 }, { points: 0 }, HOME]);
  assert.deepEqual([s.standing.read, s.standing.of, s.standing.newer, s.standing.all], ['yes', `p_g@${NOW}`, false, 6]);
  assert.deepEqual(s.standing.rooms.map((r) => [r.name, r.photos]), [['Living room and kitchen', [1, 2]], ['Terrace', [5]], ['Bedroom 1', [3]], ['Bedroom 2', []], ['Bathroom', [4]]]);
  assert.deepEqual(s.standing.photos.map((p) => [p.n, p.in, p.flag]), [[1, 'r1', null], [2, 'r1', null], [3, 'r2', null], [4, 'r4', 'brown stain on the ceiling'], [5, 'r5', null], [6, 'plan', null]]);
  ad(raw, 'p_g', 2, photos(1, 2));
  assert.equal((await sun(env)).standing.newer, true, 'and it knows when an ad came since');
});

test('what a person said of the five rooms, and where they were read to be, stands on the rooms of the reading, and the lists follow in the same write', async () => {
  const { env, raw } = await made(), score = () => (raw.prepare(`SELECT score, scored FROM sun WHERE property_id = 'p_g'`).get() as { score: number | null; scored: string });
  await saveTouch(env, 'p_g', OWNER, { room: 'living', side: keyOf(FX.row.sides[GARDEN]!), on: true }, NOW);
  await saveTouch(env, 'p_g', OWNER, { room: 'bedroom', side: keyOf(FX.row.sides[STREET]!), on: true }, NOW + 1);
  const before = score();
  await ok(env, [homeRead(NOW)]);
  const its = rooms(await sun(env)), now = score();
  assert.deepEqual([its.r1!.sides, its.r1!.by, its.r2!.sides, its.r3!.sides], [[GARDEN], 'hand', [STREET], []]);
  assert.ok(before.score !== null && now.score !== null && now.scored === `${before.scored}|r${NOW}`, `${before.scored} ${now.scored}`);
  const again = await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true });
  assert.deepEqual([await again.json(), score()], [{ ok: true, stored: 0, next: null }, now], 'nothing is left to score again');
});

test('photos that are all known by their prints are not read again: the reading stands with what was seen by it, and its photos have the addresses of now', async () => {
  const { env, raw } = await made();
  await ok(env, [homeRead(NOW - 10)]);
  assert.equal((await postAsIs(env, '/api/rooms', { contract: 2, run: 'r_1', rows: [sidesRead(NOW - 5, NOW - 10)] })).status, 200);
  ad(raw, 'p_g', 2, photos(2, 2));
  const same = homeRead(NOW, { reading: null, same: [[1, 'https://img.test/2/1.jpg', 2000, 1400], [2, 'https://img.test/2/2.jpg', 2000, 1400]], ads: { 'site-a:p_g.1': 6, 'site-a:p_g.2': 2 }, trace: null });
  assert.deepEqual(await ok(env, [same]), { ok: true, stored: 1, stale: [] });
  const its = row(raw), s = await sun(env);
  assert.deepEqual([its.read_at, its.at, JSON.parse(its.trace), JSON.parse(its.ads)], [NOW, NOW - 10, { points: 0 }, same.ads]);
  assert.deepEqual(JSON.parse(its.reading).photos.slice(0, 3).map((p: any) => [p.n, p.url, p.w, p.h, p.in]), [[1, 'https://img.test/2/1.jpg', 2000, 1400, 'r1'], [2, 'https://img.test/2/2.jpg', 2000, 1400, 'r1'], [3, 'https://img.test/1/3.jpg', 1500, 1000, 'r2']]);
  assert.deepEqual([rooms(s).r1!.sides, (await todo(env)).waiting], [[GARDEN], 0], 'its sides stand');
  assert.equal(((await (await get(env, '/api/state?kind=rooms&version=1&reader=30c849b6b4f9&most=5')).json()) as { waiting: number }).waiting, 0, 'and are not asked again');
  // Only of a reading there is, by this very edition, and of photos it has.
  assert.deepEqual(await ok(env, [{ ...same, reader: 'ffffffffffff' }]), { ok: true, stored: 0, stale: ['p_g'] });
  assert.deepEqual(await ok(env, [{ ...same, same: [[7, 'https://img.test/2/1.jpg', 1, 1]] }]), { ok: true, stored: 0, stale: ['p_g'] });
});

test('photos that are not of this home’s ads make a reading stale: it was taken apart meanwhile; the others of the batch are stored', async () => {
  const { env, raw } = await made([{ id: 'p_g' }, { id: 'p_h' }]), h = homeRead(NOW, { property_id: 'p_h', ads: { 'site-a:p_h.1': 6 } });
  setPhotos(raw, 'site-a:p_g.1', photos(5));
  assert.deepEqual(await ok(env, [homeRead(NOW), h, homeRead(NOW, { property_id: 'p_nobody' })]), { ok: true, stored: 1, stale: ['p_g', 'p_nobody'] });
  assert.deepEqual([row(raw), row(raw, 'p_h').at], [undefined, NOW]);
});

test('a look that says nothing takes nothing away', async () => {
  const { env, raw } = await made();
  await ok(env, [homeRead(NOW - 10)]);
  await ok(env, [homeRead(NOW, { why: 'answer', error: 'no room for photo 3', reading: null, trace: null, ads: {} })]);
  const its = row(raw);
  assert.deepEqual([its.read_at, its.why, its.error, its.at, JSON.parse(its.trace), (await sun(env)).standing.read], [NOW, 'answer', 'no room for photo 3', NOW - 10, { points: 0 }, 'yes']);
  const never = await made([{ id: 'p_h' }]);
  await ok(never.env, [homeRead(NOW, { property_id: 'p_h', why: 'photos', reading: null })]);
  assert.deepEqual([row(never.raw, 'p_h').at, (await sun(never.env, 'p_h')).standing.read], [null, 'failed']);
});

test('only the run that holds the lease writes, a batch whole or not at all', async () => {
  const { env, raw } = await made([{ id: 'p_g' }, { id: 'p_h' }]);
  assert.equal((await postAsIs(env, '/api/readings', { contract: 2, run: 'r_other', rows: [homeRead(NOW)] })).status, 409);
  assert.equal((await postAsIs(env, '/api/readings', { contract: 1, run: 'r_1', rows: [homeRead(NOW)] })).status, 400);
  assert.equal((await postAsIs(env, '/api/readings', { contract: 2, run: 'r_1', rows: [homeRead(NOW)] }, '')).status, 401);
  assert.equal((await get(env, '/api/readings')).status, 405);
  assert.equal((await send(env, [homeRead(NOW)], { more: 1 })).status, 400);
  assert.equal((await send(env, [homeRead(NOW), homeRead(NOW)])).status, 400, 'a home twice');
  assert.equal((await send(env, Array.from({ length: 9 }, (_, i) => homeRead(NOW, { property_id: `p_${i}` })))).status, 400, 'too many');
  raw.exec(`UPDATE runs SET lease_until = ${NOW - 1}`);
  assert.equal((await send(env, [homeRead(NOW)])).status, 409, 'a lease that ran out');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM home_reads`).get()!.n, 0);
  assert.deepEqual(await ok(env, []), { ok: true, stored: 0, stale: [] });
});

test('a balcony that a photo shows only through its door is a room without a photo, and says where it is seen', async () => {
  const { env } = await made(), with_ = (more: object) => ({ ...homeRead(NOW), reading: { ...HOME, rooms: [...HOME.rooms, { ...HOME.rooms[0]!, id: `r${HOME.rooms.length + 1}`, name: 'Balcony', is: ['balcony'], from: 'photos', why: 'past the kitchen door in photo 2', ...more }] } });
  assert.equal((await send(env, [with_({ why: null })])).status, 400, 'one that nobody says where');
  assert.equal((await send(env, [with_({ is: ['kitchen'] })])).status, 400, 'a kitchen without a photo is from the words or a plan');
  assert.equal((await send(env, [with_({})])).status, 200);
});

test('a malformed row is refused, naming the row and the field', async () => {
  const { env, raw } = await made(), of = (more: object) => ({ reading: { ...HOME, ...more } });
  const room = (more: object, n = 0) => of({ rooms: HOME.rooms.map((r, i) => (i === n ? { ...r, ...more } : r)) }), photo = (more: object, n = 0) => of({ photos: HOME.photos.map((p, i) => (i === n ? { ...p, ...more } : p)) });
  const { light: _, ...dark } = HOME.rooms[0]!;
  const bad: Array<[string, Record<string, unknown>]> = [
    ['property_id', { property_id: 'p g' }], ['read_at', { read_at: NOW + DAY }], ['reader', { reader: 'v1' }], ['ads', { ads: [] }], ['ads', { ads: { a: -1 } }], ['stray', { stray: 1 }], ['why', { why: 'tired', reading: null }],
    ['reading', { why: 'answer' }], ['reading', { reading: null }], ['reading', { same: [[1, 'https://img.test/1/1.jpg', 1, 1]] }], ['error', { error: 'x'.repeat(301) }], ['error', { error: 'a\nb' }], ['trace', { trace: 'text' }], ['trace', { trace: { a: 'x'.repeat(12_000) } }],
    ['same', { reading: null, same: [] }], ['same', { reading: null, same: [[1, 'http://img.test/1.jpg', 1, 1]] }], ['same', { reading: null, same: [[1, 'https://img.test/1/1.jpg', 1, 1], [1, 'https://img.test/1/2.jpg', 1, 1]] }],
    ['reading', of({ shows: 'a home' })], ['reading', of({ more: 1 })], ['reading', of({ rooms: null })], ['reading', of({ photos: [] })], ['reading', of({ all: 5 })], ['reading', of({ rang: ['bell'] })], ['reading', of({ rang: ['plan', 'plan'] })],
    ['reading', of({ flags: [{ photo: 9, what: 'damp' }] })], ['reading', of({ flags: [{ photo: 1, what: '' }] })], ['reading', of({ missing: [''] })], ['reading', of({ unsure: ['x'.repeat(201)] })],
    ['reading', room({ id: 'r2' })], ['reading', room({ is: [] })], ['reading', room({ is: ['living', 'living'] })], ['reading', room({ is: ['pool'] })], ['reading', room({ name: 'bedroom 1' })], ['reading', room({ name: 'x'.repeat(61) })],
    ['reading', room({ name: 'Living \u202eroom' })], ['reading', room({ name: 'Living \ud83d' })], ['reading', room({ seen: 'white\u200f walls' })], ['reading', room({ floor: 61 })], ['reading', room({ m2: 0 })], ['reading', room({ from: 'words' })], ['reading', room({ from: 'photos' }, 2)], ['reading', room({ more: 1 })],
    ['reading', of({ rooms: [dark, ...HOME.rooms.slice(1)] })],
    ['reading', photo({ n: 2 })], ['reading', photo({ print: 'x' })], ['reading', photo({ url: 'javascript:alert(1)' })], ['reading', photo({ w: 0 })], ['reading', photo({ in: 'r9' })], ['reading', photo({ in: 'unsorted' })], ['reading', photo({ window: 1 })],
    ['reading', photo({ sees: '' })], ['reading', photo({ real: 'painted' })], ['reading', photo({ of: 'another' })], ['reading', photo({ of: 'mine' })],
  ];
  for (const [field, change] of bad) {
    const res = await send(env, [{ ...homeRead(NOW), ...change }]), words = (await res.json() as { error: string }).error;
    assert.equal(res.status, 400, `${field}: ${JSON.stringify(change).slice(0, 90)}`);
    assert.match(words, new RegExp(`^readings 1 \\(.*\\): "${field}" `), JSON.stringify(change).slice(0, 90));
  }
  assert.equal((await send(env, 'x' as never)).status, 400);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM home_reads`).get()!.n, 0);
});

test('a home gone for sixty days keeps no reading; one gone a week does', async () => {
  const { env, raw } = await made([{ id: 'p_g' }, { id: 'p_h' }]);
  await ok(env, [homeRead(NOW), homeRead(NOW, { property_id: 'p_h', ads: { 'site-a:p_h.1': 6 } })]);
  raw.exec(`UPDATE properties SET status = 'gone', last_seen = CASE id WHEN 'p_g' THEN ${NOW - 61 * DAY} ELSE ${NOW - 7 * DAY} END`);
  assert.equal((await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true })).status, 200);
  assert.deepEqual(raw.prepare(`SELECT property_id FROM home_reads`).all().map((r: any) => r.property_id), ['p_h']);
});

test('a photo of the reading that no ad has any more has the home looked at again: other photos may stand in their place, as many as before, and the page would show none that moved', async () => {
  const { env, raw } = await made(), key = 'site-a:p_g.1';
  await ok(env, [homeRead(NOW - 10)]);
  setPhotos(raw, key, [...photos(6)].reverse());
  assert.equal((await todo(env)).waiting, 0, 'another order is no other photo');
  setPhotos(raw, key, [...photos(5), ...photos(1, 2)]);
  assert.deepEqual([(await todo(env)).waiting, (await todo(env)).rows[0]!.prints.length], [1, 6], 'one of six was swapped');
  setPhotos(raw, key, photos(6, 2));
  assert.equal((await todo(env)).waiting, 1, 'all have moved');
  await ok(env, [homeRead(NOW, { reading: null, trace: null, same: [2, 3, 4, 5, 6].map((n) => [n, photos(6, 2)[n - 1], 1500, 1000]) })]);
  assert.equal((await todo(env)).waiting, 0, 'once is enough, though its first photo is gone');
  setPhotos(raw, key, [...photos(1, 3), ...photos(6, 2).slice(1)]);
  assert.equal((await todo(env)).waiting, 0, 'the one that was gone stays so, wherever another stands');
  await ok(env, [homeRead(NOW + 1, { reading: null, trace: null, same: photos(6, 4).map((_, n) => [n + 1, photos(6, 2)[n], 1500, 1000]).slice(1) })]);
  setPhotos(raw, key, [...photos(5, 2), ...photos(1, 5)]);
  assert.equal((await todo(env)).waiting, 1, 'the next swap is seen');
  setPhotos(raw, key, photos(6, 2));
  await ok(env, [homeRead(NOW + 2, { reading: null, trace: null, same: photos(6, 2).map((u, n) => [n + 1, u, 1500, 1000]) })]);
  assert.ok(JSON.parse(row(raw).reading).photos.every((q: object) => !('gone' in q)), 'one that came back is there');
  setPhotos(raw, key, photos(6, 3));
  assert.equal((await todo(env)).waiting, 1, 'and is missed when it goes');
});

test('such a home whose new look fails is not asked for in every run: the reading of before stays, and it comes again as any home whose look failed', async () => {
  for (const why of ['answer', 'photos', 'refused', 'portal']) {
    const { env, raw } = await made([{ id: 'p_g' }]);
    await ok(env, [homeRead(NOW - 2 * DAY)]);
    setPhotos(raw, 'site-a:p_g.1', photos(6, 7));
    assert.equal((await todo(env)).waiting, 1, 'every photo has another address');
    await ok(env, [homeRead(NOW - 60_000, { why, reading: null, trace: null, error: 'x' })]);
    assert.equal((await todo(env)).waiting, 0, why);
    assert.ok(row(raw).reading, 'the reading of before');
    raw.prepare(`UPDATE home_reads SET read_at = ?`).run(NOW - 2 * DAY);
    assert.equal((await todo(env)).waiting, why === 'portal' || why === 'photos' ? 1 : 0, why);
  }
});

test('a reading of a flat that is another home by now goes when a run begins its sums, however that came about; its score goes with it, and the home is read again', async () => {
  const { env, raw } = await made([{ id: 'p_g', key: KEY }, { id: 'p_h' }]), both = { 'site-a:p_g.1': 6, 'site-a:p_h.1': 6 };
  await ok(env, [homeRead(NOW, { ads: both }), homeRead(NOW, { property_id: 'p_h', ads: { 'site-a:p_h.1': 6 } })]);
  assert.equal((await postAsIs(env, '/api/rooms', { contract: 2, run: 'r_1', rows: [sidesRead(NOW, NOW)] })).status, 200);
  const list = () => (raw.prepare(`SELECT score FROM sun WHERE property_id = 'p_g'`).get() as { score: number | null }).score;
  assert.notEqual(list(), null);
  assert.equal((await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true })).status, 200);
  assert.deepEqual([raw.prepare(`SELECT property_id FROM home_reads`).all().map((r: any) => r.property_id), list(), (await sun(env)).standing.read], [['p_h'], null, 'soon']);
  assert.deepEqual(ids(await todo(env)), ['p_g']);
  // One that is joined to another now keeps its own, for the day they are taken apart.
  raw.exec(`UPDATE properties SET merged_into = 'p_g' WHERE id = 'p_h'; UPDATE listings SET property_id = 'p_g' WHERE property_id = 'p_h'`);
  await postAsIs(env, '/api/sun', { contract: 2, run: 'r_1', rows: [], rescore: true });
  assert.equal(row(raw, 'p_h').at, NOW);
});

test('an ad whose photos are no list stops nobody: neither the homes handed out for their rooms or sides, nor a batch that is stored', async () => {
  const { env, raw } = await made([{ id: 'p_g', key: KEY }, { id: 'p_h' }]);
  await ok(env, [homeRead(NOW)]);
  ad(raw, 'p_g', 2, []);
  raw.exec(`UPDATE listings SET data = json_set(data, '$.photos', 'https://img.test/2/1.jpg') WHERE key = 'site-a:p_g.2'`);
  assert.deepEqual([ids(await todo(env)), ids(await todo(env, { reader: 'ffffffffffff' }))], [['p_h'], ['p_g', 'p_h']]);
  assert.equal((await get(env, '/api/state?kind=rooms&version=1&reader=30c849b6b4f9&most=5')).status, 200);
  assert.deepEqual(await ok(env, [homeRead(NOW + 1)]), { ok: true, stored: 1, stale: [] });
});
