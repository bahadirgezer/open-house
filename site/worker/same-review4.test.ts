// Four things Same home? must keep: the place when a join is taken apart, his
// tap landing while his Same home is written, his answers on an ad joined in, a reason sent from
// the page of an ad since joined.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, INPUT, ntfyInbox, post, session, testDb, verdict } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';

const inbox = ntfyInbox();
const T = Date.now() - 3_600_000;
const RUN = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T + n * 60_000, finished: T + n * 60_000 + 1000 });
const ad = (key: string, pid: string) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id: pid, source, source_id, url: `https://www.${source}.test/${source_id}`, data: {}, hash: 'h', row_hash: 'r', price: 512000, status: 'for_sale', missed_runs: 0, gone: false };
};
let n = 0;
async function click(env: any, path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, tap: `rv4-${String(++n).padStart(8, '0')}` })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
}
async function ok(env: any, body: unknown) {
  const r = await post(env, '/api/ingest', body);
  assert.equal(r.status, 200, await r.clone().text());
  return r.json();
}
const pairOf = (raw: any) => Number(raw.prepare(`SELECT id FROM match_candidates`).get()!.id);
const places = (raw: any) => raw.prepare(`SELECT property_id, precision, looked_up_at FROM place ORDER BY property_id`).all().map((r: any) => `${r.property_id}:${r.precision}:${r.looked_up_at}`);

// ---------------------------------------------------------------- 1. the place, when a join is taken apart

const LAT = 51.0131, LON = 4.4511;
const A = { id: 'p_a', postcode: '2801', street: 'Proefstraat', number: null, lat: LAT, lon: LON, price: 512000, status: 'for_sale', type: 'house' };
const B = { ...A, id: 'p_b', number: '57', lat: LAT + 2 / 110_574 };
const PLACE = {
  property_id: 'p_b', looked_up_at: T - 60_000, read_lat: B.lat, read_lon: B.lon, region: 'be-vl', precision: 'exact',
  parcel_capakey: '12345A0001/00A000', parcel_ring: [[51.0130, 4.45105], [51.0130, 4.45115], [51.0132, 4.45115], [51.0132, 4.45105], [51.0130, 4.45105]],
  parcel_m2: 156, parcel_source: 'Adpf', garden_lat: 51.01305, garden_lon: 4.4511, noise_front: 'Lden6569', noise_garden: 'Lden6064',
  noise_source: 'geluidsbelastingskaart 2021', flood_plot: 0, flood_near: 2, flood_source: 'VMM 2023', error: null,
};

for (const by of ['his Same home', 'the run\'s merge']) {
  test(`1. joined by ${by} and taken apart: each home has the place it had, and the home with no number shows none read at the other's`, async () => {
    const { env, raw } = testDb();
    await ok(env, { run: RUN(1), properties: [A], listings: [ad('site-b:1', 'p_a')] });
    await ok(env, { run: RUN(2), properties: [B], listings: [ad('site-a:2', 'p_b')], places: [PLACE] });
    if (by === 'his Same home') {
      await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
      assert.equal((await click(env, `/same/${pairOf(raw)}`, { answer: 'same', ads_a: 'site-b:1', ads_b: 'site-a:2' })).status, 200);
    } else {
      await ok(env, { run: RUN(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
    }
    assert.deepEqual(places(raw), [`p_a:exact:${PLACE.looked_up_at}`], 'joined: the home that stays reads the place of the ad with the number');
    assert.equal((await click(env, '/p/p_a/separate', { home: 'p_a', listing: 'site-a:2', shown: 'site-b:1,site-a:2' })).status, 200);
    assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, null, 'apart');
    assert.deepEqual(places(raw), [`p_b:exact:${PLACE.looked_up_at}`], 'apart: the place goes back to the home it was read for');
  });
}

test('1. a place read at the point of a house number is never shown for a home without one', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [{ ...A, number: '57' }], listings: [ad('site-b:1', 'p_a')], places: [{ ...PLACE, property_id: 'p_a', read_lat: A.lat, read_lon: A.lon }] });
  const shown = async () => (await browse(env, '/p/p_a', { headers: { cookie: await session(env) } })).text();
  assert.match(await shown(), /Lden|65–69 dB at the front/);
  raw.prepare(`UPDATE properties SET number = NULL WHERE id = 'p_a'`).run();   // however it came to lose its number
  assert.doesNotMatch(await shown(), /65–69 dB at the front/, 'no reading of a numbered point under a home with no number');
});

// ---------------------------------------------------------------- 3. his tap, landing while his Same home is written

const H = (id: string, number: string) => ({ id, postcode: '2801', street: 'Proefstraat', number, lat: 50.9965, lon: 4.4486, price: 400000, status: 'for_sale', type: 'apartment' });
for (const what of ['an answer', 'a note', 'a mark']) {
  test(`3. ${what} on the newer home, landing between his Same home's look and its write: the home he acted on stays`, async () => {
    const { env, raw, between } = testDb();
    await ok(env, { run: RUN(1), properties: [H('p_old', '1')], listings: [ad('site-a:1', 'p_old')] });     // seen first
    await ok(env, { run: RUN(2), properties: [H('p_new', '2')], listings: [ad('site-e:2', 'p_new')] });
    await ok(env, { run: RUN(3), candidates: [{ a: 'p_new', b: 'p_old', reason: 'same building' }] });
    let tapped: Response | null = null;
    between(/INSERT INTO joins/, async () => {
      tapped = what === 'an answer' ? await click(env, '/p/p_new/react', { thumb: '1', home: 'p_new', was: '' })
        : what === 'a note' ? await click(env, '/p/p_new/note', { body: 'call the agent', home: 'p_new' })
          : await click(env, '/p/p_new/mark/light', { value: '1', home: 'p_new', was: '' });
    });
    const res = await click(env, `/same/${pairOf(raw)}`, { answer: 'same', ads_a: 'site-e:2', ads_b: 'site-a:1' });
    assert.equal(res.status, 200);
    assert.equal(tapped!.status, 200);
    const into = (id: string) => raw.prepare(`SELECT merged_into FROM properties WHERE id = ?`).get(id)!.merged_into;
    assert.deepEqual([into('p_new'), into('p_old')], [null, 'p_new'], 'the home he acted on stays, and the other goes into it');
  });
}

// ---------------------------------------------------------------- 2. his answers on an ad joined in are heard

test('2. after his Same home, his No on the ad joined in holds back a push for the home, and its judge hears it', async () => {
  const { env, raw } = testDb();
  const H2 = (id: string, number: string) => ({ ...H(id, number), bedrooms: 2, living_m2: 90 });
  await ok(env, { run: RUN(1), properties: [H2('p_a', '1')], listings: [ad('site-a:1', 'p_a')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H2('p_b', '1A')], listings: [ad('site-e:2', 'p_b')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_b', tier: 'maybe' })] });
  assert.equal((await click(env, '/p/p_a/note', { body: 'ask about the roof', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '-1', because: 'too dark', home: 'p_b', was: '' })).status, 200);
  const fin = await browse(env, '/taste/finish', { method: 'POST', redirect: 'manual', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
  assert.ok([200, 303].includes(fin.status), String(fin.status));
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  assert.equal((await click(env, `/same/${pairOf(raw)}`, { answer: 'same', ads_a: 'site-a:1', ads_b: 'site-e:2' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  const home = await (await get(env, `/api/state?kind=home&id=p_a&hunt=${OWNER_HUNT}`)).json();
  assert.deepEqual(home.answers.map((a: any) => a.thumb), [-1], 'the judge of the home hears his No on the ad joined in');
  const before = inbox.length;
  await ok(env, { run: RUN(4), inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', stage: 'final', tier: 'opportunity', score: 88 })] });
  assert.equal(inbox.length - before, 0, 'no push for a home he turned down on one of its ads');
});

// ---------------------------------------------------------------- 5. a reason from the page of an ad since joined

test('5. a reason sent from the page of an ad since joined is not applied: the No it explains stays on that ad', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_old', '1')], listings: [ad('site-a:1', 'p_old')] });
  await ok(env, { run: RUN(2), properties: [H('p_new', '2')], listings: [ad('site-e:2', 'p_new')] });
  assert.equal((await click(env, '/p/p_old/react', { thumb: '-1', home: 'p_old', was: '' })).status, 200);
  assert.equal((await click(env, '/p/p_new/react', { thumb: '-1', home: 'p_new', was: '' })).status, 200);
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_new', b: 'p_old', reason: 'same building' }] });
  assert.equal((await click(env, `/same/${pairOf(raw)}`, { answer: 'same', ads_a: 'site-e:2', ads_b: 'site-a:1' })).status, 200);
  const before = raw.prepare(`SELECT property_id, thumb, reason FROM reactions ORDER BY id`).all();
  const res = await click(env, '/p/p_new/reason', { reason: 'price', home: 'p_new' });
  assert.equal(res.headers.get('x-stale'), '1', 'not applied, and his page says so');
  assert.deepEqual(raw.prepare(`SELECT property_id, thumb, reason FROM reactions ORDER BY id`).all(), before, 'no answer of his changed');
});
