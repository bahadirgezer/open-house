import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, INPUT, post, setSteps, stepNow, testDb, verdict } from './lib/testdb.ts';
import { OWNER_HUNT } from './people.ts';

const T = 1_700_000_000_000;   // a real time in milliseconds: ingest refuses anything that is not
const RUN = { id: 'r_1', kind: 'normal', started: T + 1000, finished: T + 1500, summary: null };
const PROP = { id: 'p_1', postcode: '2801', street: 'Voorbeeldsesteenweg', number: '77', box: null, lat: 51.0065, lon: 4.4486,
  type: 'house', bedrooms: 4, living_m2: 131, plot_m2: 160, price: 507000, status: 'for_sale', main_photo: null };
const LISTING = { key: 'site-a:90000021', property_id: 'p_1', source: 'site-a', source_id: '90000021', url: 'https://x',
  data: { price: 507000 }, hash: 'h1', row_hash: 'r1', price: 507000, status: 'for_sale', missed_runs: 0, gone: false };
const EVENT = { property_id: 'p_1', listing_key: 'site-a:90000021', at: 1000, kind: 'new', old: null, new: '507000' };
const VERDICT = verdict({ tradeoffs: ['no garage'], unknowns: ['garage?'], energy: 'B, 168 kWh', models: 'sonnet-5.5' });
// The assessor's opportunity the final call stands on (store.ts verdict_guard), in the same batch.
const ASSESS = verdict({ stage: 'assess', tier: 'opportunity', score: 80, models: 'sonnet-5.5' });
const HEALTH = { source: 'site-a', requests: 12, results: 57, parse_failures: 0, blocks: 0, outcome: 'ok', detail: '' };
const PROPOSAL = { id: 'pr_1', kind: 'preferences', hunt: OWNER_HUNT, base_version: 1, text: 'A garage outweighs 500 m.', diff: '+ A garage outweighs 500 m', rationale: 'three thumbs down' };
const BATCH = { run: RUN, properties: [PROP], listings: [LISTING], events: [EVENT], inputs: [INPUT], verdicts: [ASSESS, VERDICT], health: [HEALTH], proposals: [PROPOSAL] };
const count = (raw: any, table: string) => raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('ingest needs the bearer token', async () => {
  const { env } = testDb();
  assert.equal((await post(env, '/api/ingest', BATCH, 'wrong')).status, 401);
  assert.equal((await post(env, '/api/ingest', BATCH, '')).status, 401);
});

test('a batch is stored', async () => {
  const { env, raw } = testDb();
  const res = await post(env, '/api/ingest', BATCH);
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).counts, { properties: 1, listings: 1, events: 1, verdicts: 2, health: 1, proposals: 1,
    inputs: 1, pages: 0, merges: 0, candidates: 0, skipped: 0, mail: 0, places: 0, register_ids: 0, missed: 0, register_checked: 0, prints: 0, settled: 0, reports: 0, readdressed: 0 });
  const v = raw.prepare(`SELECT * FROM verdicts WHERE stage = 'final'`).get();
  assert.equal(v.id, `p_1:r_1:final:${OWNER_HUNT}`);
  assert.equal(v.unknowns, '["garage?"]');
  assert.equal(raw.prepare('SELECT data FROM listings').get().data, '{"price":507000}');
});

test('the same batch twice changes nothing', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', BATCH);
  raw.exec(`UPDATE proposals SET decision = 'accepted', decided_at = 1500`);
  assert.equal((await post(env, '/api/ingest', BATCH)).status, 200);
  for (const t of ['properties', 'listings', 'events', 'source_health', 'runs', 'proposals']) assert.equal(count(raw, t), 1, t);
  assert.equal(count(raw, 'verdicts'), 2, 'the assessment and its final call, once each');
  assert.equal(raw.prepare('SELECT decision FROM proposals').get().decision, 'accepted', 'a resent proposal does not undo his decision');
});

test('a new verdict replaces the current one and keeps the old', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', BATCH);
  await post(env, '/api/ingest', { run: { ...RUN, id: 'r_2', started: T + 2000 }, verdicts: [{ ...VERDICT, tier: 'opportunity', score: 88 }] });
  assert.deepEqual(raw.prepare(`SELECT id, current FROM verdicts WHERE stage = 'final' ORDER BY at`).all().map((r: any) => [r.id, r.current]),
    [[`p_1:r_1:final:${OWNER_HUNT}`, 0], [`p_1:r_2:final:${OWNER_HUNT}`, 1]]);
});

test('an update keeps first_seen and what he set', async () => {
  const { env, raw } = testDb();
  await post(env, '/api/ingest', BATCH);
  setSteps(raw, 'true', 'visiting', 1500);
  await post(env, '/api/ingest', { run: { ...RUN, id: 'r_2', started: T + 2000 }, properties: [{ ...PROP, price: 502000 }] });
  const p = raw.prepare('SELECT * FROM properties').get();
  assert.deepEqual([p.price, p.first_seen, p.last_seen, stepNow(raw, p.id)], [502000, T + 1000, T + 2000, 'visiting']);
});

test('a listing for an unknown property is refused whole', async () => {
  const { env, raw } = testDb();
  const res = await post(env, '/api/ingest', { run: RUN, properties: [PROP], listings: [{ ...LISTING, property_id: 'p_nope' }] });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /site-a:90000021/);
  assert.equal(count(raw, 'properties'), 0);
});

test('a batch over 50 rows, a bad tier, and a missing run are refused', async () => {
  const { env } = testDb();
  const many = Array.from({ length: 51 }, (_, i) => ({ ...PROP, id: `p_${i}` }));
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: many })).status, 413);
  assert.equal((await post(env, '/api/ingest', { run: RUN, properties: [PROP], verdicts: [{ ...VERDICT, tier: 'great' }] })).status, 400);
  assert.equal((await post(env, '/api/ingest', { verdicts: [VERDICT] })).status, 400);
  assert.equal((await get(env, '/api/ingest')).status, 405);
});

test('a property-level event, with no listing, is also stored once', async () => {
  const { env, raw } = testDb();
  const gone = { property_id: 'p_1', listing_key: null, at: 3000, kind: 'gone', old: null, new: null };
  await post(env, '/api/ingest', { run: RUN, properties: [PROP], events: [gone] });
  await post(env, '/api/ingest', { run: RUN, properties: [PROP], events: [gone] });
  assert.equal(count(raw, 'events'), 1);
});
