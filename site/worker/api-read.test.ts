import { test } from 'node:test';
import assert from 'node:assert/strict';
import { get, seed, T0, testDb } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';

const HUNT = `&hunt=${OWNER_HUNT}`;   // contract 2: a read of one home names its hunt

test('state pages listings by key', async () => {
  const { env } = testDb();
  await seed(env, 3);                                    // p_0..p_2, each with listing site-a:0..2, p_0 judged
  const one = await (await get(env, '/api/state?kind=listings')).json();
  assert.deepEqual(one.rows.map((r: any) => r.key), ['site-a:0', 'site-a:1', 'site-a:2']);
  assert.deepEqual(Object.keys(one.rows[0]).sort(), ['bedrooms', 'box', 'build_year', 'condition', 'epc_kwh', 'epc_ref', 'gone', 'hash', 'key', 'last_seen', 'lat', 'living_m2', 'lon',
    'missed_runs', 'number', 'postcode', 'price', 'property_id', 'row_hash', 'seen_in_search', 'source', 'status', 'street', 'type', 'url']);
  assert.equal(one.rows[0].gone, false);
  assert.equal(one.next, null);
  const after = await (await get(env, '/api/state?kind=listings&after=site-a:1')).json();
  assert.deepEqual(after.rows.map((r: any) => r.key), ['site-a:2']);
});

test('a full page names the next cursor', async () => {
  const { env, raw } = testDb();
  raw.exec(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_0', 1, 1)`);
  const ins = raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
    VALUES (?, 'p_0', 's', ?, 'u', '{}', 'h', 'r', 1, 1)`);
  for (let i = 0; i < 501; i++) ins.run(`s:${String(i).padStart(4, '0')}`, String(i));
  const page = await (await get(env, '/api/state?kind=listings')).json();
  assert.equal(page.rows.length, 500);
  assert.equal(page.next, 's:0499');
});

test('state says which properties have no verdict, and the meta', async () => {
  const { env } = testDb();
  await seed(env, 2);
  const props = await (await get(env, '/api/state?kind=properties')).json();
  assert.deepEqual(props.rows.map((r: any) => [r.id, r.verdicts[OWNER_HUNT]?.stage ?? null]), [['p_0', 'final'], ['p_1', null]]);
  assert.deepEqual(props.rows[1].verdicts, {});
  assert.deepEqual(await (await get(env, '/api/state?kind=meta')).json(), { contract: 2, calibrated: false, calibrated_at: null, last_run: T0, running: null });
  assert.equal((await get(env, '/api/state?kind=nope')).status, 400);
  assert.equal((await get(env, '/api/state?kind=meta', 'wrong')).status, 401);
});

// What he did on the site reaches the run through /api/actions: worker/actions.test.ts.

test('the run can read one home in full: everything its judge needs', async () => {
  const { env, raw } = testDb();
  await seed(env, 2);                                    // p_0 has a verdict, p_1 has none
  raw.exec(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES
              ('p_0', 'site-a:0', ${T0 + 5}, 'price', '410000', '400000'), ('p_0', 'site-a:0', ${T0 + 1}, 'new', NULL, '410000'),
              ('p_0', 'site-a:0', ${T0 + 9}, 'photos', '12', '20');
            UPDATE listings SET data = '{"description":"Bright house","photos":["https://x/a.jpg"]}' WHERE key = 'site-a:0';
            INSERT INTO reactions (property_id, at, thumb, reason, undone_at) VALUES ('p_0', 100, -1, 'price', 200), ('p_0', 300, 1, 'light', NULL)`);
  const home = await (await get(env, `/api/state?kind=home&id=p_0${HUNT}`)).json() as any;
  assert.deepEqual([home.property.id, home.property.postcode, home.property.price, home.property.merged_into], ['p_0', '2800', 410000, null]);
  assert.deepEqual(home.listings.map((l: any) => [l.key, l.source, l.data.description, l.data.photos.length, l.gone]),
    [['site-a:0', 'site-a', 'Bright house', 1, false]]);
  assert.deepEqual(home.history.map((e: any) => [e.kind, e.old, e.new]), [['new', null, '410000'], ['price', '410000', '400000']], 'prices and status, oldest first');
  assert.deepEqual([home.verdict.stage, home.verdict.tier, typeof home.verdict.input_hash, home.verdict.judge_version], ['final', 'maybe', 'string', 'jv1']);
  assert.equal(home.verdict.places, null, 'nothing kept of what its input read of the places');
  raw.exec(`UPDATE verdicts SET places = '[{"id":"pl_ourtrain","km":0.7},{"id":"pl_ourtowns","km":null}]' WHERE property_id = 'p_0' AND current = 1`);
  const again = await (await get(env, `/api/state?kind=home&id=p_0${HUNT}`)).json() as any;
  assert.deepEqual(again.verdict.places, [{ id: 'pl_ourtrain', km: 0.7 }, { id: 'pl_ourtowns', km: null }], 'and what it did, so a pin moved a few metres is no new input');
  assert.deepEqual(home.answers, [{ at: 300, thumb: 1, reason: 'light', because: null, by: OWNER }], 'his answers that stand, not the one he took back');
  assert.deepEqual(home.notes, [], 'no notes');
  assert.equal(((await (await get(env, `/api/state?kind=home&id=p_1${HUNT}`)).json()) as any).verdict, null);
  assert.equal((await get(env, `/api/state?kind=home&id=p_nope${HUNT}`)).status, 404);
  assert.equal((await get(env, `/api/state?kind=home&id=p%20x${HUNT}`)).status, 400);
});
