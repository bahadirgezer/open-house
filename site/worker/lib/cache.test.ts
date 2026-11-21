// What the pages keep once per change (lib/cache.ts): a number is worked out once, read after
// that, and worked out anew after any write it depends on. The rule: after any
// write, the next page view shows the new numbers. What a run writes while it is still at work may wait
// up to 15 minutes (../lists-in-a-run.test.ts): the runs here are done as they are sent.
// Each write here is one the site takes: a batch
// of the run, an answer of his, an answer about a pair. And every call of the Worker in every
// test holds the register (lib/testdb.ts): one that writes what a kept number reads without
// saying so in that same call fails.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changed, KEPT_AT_MOST, keptRead, ofHunt, once } from './cache.ts';
import { OWNER_HUNT, OWNER } from '../people.ts';
import { browse, byHand, INPUT, ntfyInbox, post, session, T0, testDb, verdict } from './testdb.ts';

ntfyInbox();
type Env = Parameters<typeof post>[0];
const HOUR = 3_600_000;
let runs = 0;
/** The next run: a second after the one before, counted from T0, or from `from` (a time of the site's clock). */
const run = (from = T0) => { runs += 1; return { id: `r_k${runs}`, kind: 'normal', started: from + runs * 1000, finished: from + runs * 1000 + 500 }; };
let numbers = 0;
const home = (id: string, o: { postcode?: string; price?: number; m2?: number } = {}) => ({ id, postcode: o.postcode ?? '2800', street: 'Teststraat',
  number: String(++numbers), box: null, lat: 51.0065 + numbers / 1000, lon: 4.4686, type: 'apartment', bedrooms: 2, living_m2: o.m2 ?? 100, plot_m2: null,
  price: o.price ?? 400000, status: 'for_sale', main_photo: null });
const ad = (id: string, price = 400000) => ({ key: `site-a:${id.slice(2)}`, property_id: id, source: 'site-a', source_id: id.slice(2), url: `https://x/${id}`,
  data: { photos: [] }, hash: `h${id}`, row_hash: `r${id}`, price, status: 'for_sale', missed_runs: 0, gone: false });
const judged = (id: string, tier: string, score: number) => verdict({ property_id: id, tier, score, why: `why ${id}` });

/** A batch of the run, as it sends one. */
async function send(env: Env, body: Record<string, unknown>, from?: number): Promise<void> {
  const res = await post(env, '/api/ingest', { run: run(from), ...body });
  assert.equal(res.status, 200, await res.clone().text());
}
/** Homes, their ads and their verdicts, in one batch. */
const homes = (env: Env, list: Array<[string, string, number, { postcode?: string; price?: number; m2?: number }?]>, from?: number) =>
  send(env, { inputs: [INPUT], properties: list.map(([id, , , o]) => home(id, o)), listings: list.map(([id, , , o]) => ad(id, o?.price)),
    verdicts: list.map(([id, tier, score]) => judged(id, tier, score)) }, from);

const as = async (env: Env, path: string, init: RequestInit = {}) => browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const tap = (env: Env, path: string, fields: Record<string, string>) => as(env, path, { method: 'POST', body: new URLSearchParams(fields) });
/** The homes in Today's list, in its order. */
const today = async (env: Env) => [...new Set([...(await html(env, '/')).matchAll(/<li class="row[^"]*"><a href="\/\?p=(p_[a-z0-9_]+)"/g)].map((m) => m[1]!))];
const shortlist = async (env: Env) => {
  const part = (await html(env, '/')).split('<h2>Your shortlist</h2>')[1]?.split('</ol>')[0] ?? '';
  return [...new Set([...part.matchAll(/<a href="\/\?p=(p_[a-z0-9_]+)"/g)].map((m) => m[1]!))];
};
const allCount = async (env: Env, query = 'tier=opportunity') => ((await (await as(env, `/all/count?${query}`)).json()) as { n: number }).n;

// ---------------------------------------------------------------- the rule itself

test('a number is worked out once, read after that, and worked out anew once what it depends on has changed', async () => {
  const { env, calls } = testDb();
  let worked = 0;
  const work = async () => ({ n: ++worked });
  assert.deepEqual(await once(env, 'k', 'data', work), { n: 1 });
  assert.deepEqual(await once(env, 'k', 'data', work), { n: 1 }, 'read, not worked out again');
  calls();
  await once(env, 'k', 'data', work);
  assert.equal(calls(), 1, 'reading it is one read: the counters and the number');
  await env.DB.batch([changed(env.DB, 'answers', OWNER_HUNT)]);
  assert.deepEqual(await once(env, 'k', 'data', work), { n: 1 }, 'his answers about a home are not what this one depends on');
  await env.DB.batch([changed(env.DB, 'data')]);
  assert.deepEqual(await once(env, 'k', 'data', work), { n: 2 }, 'the data changed: worked out anew');

  let mine = 0;
  const his = async () => ++mine;
  const h = ofHunt(OWNER_HUNT, 'h');   // a number kept on answers is a hunt's
  assert.equal(await once(env, h, 'answers', his), 1);
  await env.DB.batch([changed(env.DB, 'answers', OWNER_HUNT)]);
  assert.equal(await once(env, h, 'answers', his), 2, 'an answer of his');
  await env.DB.batch([changed(env.DB, 'data')]);
  assert.equal(await once(env, h, 'answers', his), 3, 'and the data too: what is kept on his answers is kept on the data');
  assert.equal(await once(env, h, 'answers', his), 3);

  // A list in the order of the homes' sun: the answers, the data, the sun's own counter, and a room set by hand, which moves none.
  let sunny = 0;
  const lit = async () => ++sunny, s = ofHunt(OWNER_HUNT, 's');
  assert.deepEqual([await once(env, s, 'sun', lit), await once(env, s, 'sun', lit)], [1, 1]);
  await env.DB.batch([changed(env.DB, 'answers', OWNER_HUNT)]);
  assert.equal(await once(env, s, 'sun', lit), 2, 'an answer of his');
  await env.DB.batch([changed(env.DB, 'data')]);
  assert.equal(await once(env, s, 'sun', lit), 3, 'the data');
  await env.DB.prepare(`UPDATE data_version SET sun = sun + 1 WHERE one = 1`).run();
  assert.equal(await once(env, s, 'sun', lit), 4, 'hours of sun the run wrote');
  await env.DB.batch([env.DB.prepare(`INSERT INTO properties (id, first_seen, last_seen) VALUES ('p_set', 1, 1)`),
    env.DB.prepare(`INSERT INTO sun_set (property_id, at, person_id, rooms) VALUES ('p_set', 5000, (SELECT id FROM people LIMIT 1), '{}')`), changed(env.DB, 'data')]);
  assert.equal(await once(env, s, 'sun', lit), 5);
  await env.DB.prepare(`UPDATE sun_set SET at = 6000 WHERE property_id = 'p_set'`).run();
  assert.deepEqual([await once(env, s, 'sun', lit), await once(env, s, 'sun', lit)], [6, 6], 'a room set by hand, once');
  calls();
  await once(env, s, 'sun', lit);
  assert.equal(calls(), 1);
  assert.throws(() => keptRead(env.DB, 'k', 'sun', ''), /only a number of a hunt/);
});

test('a number kept by the deploy before is worked out anew by this one, once, and the old one is not read again', async () => {
  const { env } = testDb();
  let worked = 0;
  const work = async () => ({ n: ++worked });
  const before = { ...env, BUILD: { id: 'v1' } }, after = { ...env, BUILD: { id: 'v2' } };
  assert.deepEqual(await once(before, 'k', 'data', work), { n: 1 });
  assert.deepEqual(await once(before, 'k', 'data', work), { n: 1 }, 'read, not worked out again');
  assert.deepEqual(await once(after, 'k', 'data', work), { n: 2 }, 'the new deploy works it out with its own code');
  assert.deepEqual(await once(after, 'k', 'data', work), { n: 2 }, 'and keeps it');
  assert.deepEqual(await once(env, 'k', 'data', work), { n: 3 }, 'one with no deploy (the tests) is a deploy of its own');
  const kept = await env.DB.prepare(`SELECT version FROM cached WHERE key = 'k'`).first<{ version: string }>();
  assert.equal(kept?.version, 'd1', 'one row per number, the latest deploy\'s');
  await env.DB.batch([changed(env.DB, 'data')]);
  assert.deepEqual(await once(after, 'k', 'data', work), { n: 4 }, 'and a write still works it out anew');
});

test('a number worked out while a write lands is kept under the counters from before it, so the next look works it out again', async () => {
  const { env, between } = testDb();
  let worked = 0;
  // The write lands between the look at the counters and the working out.
  between(/SELECT 'worked'/, () => env.DB.batch([changed(env.DB, 'data')]));
  const work = async () => { await env.DB.prepare(`SELECT 'worked' AS w`).first(); return ++worked; };
  assert.equal(await once(env, 'k', 'data', work), 1);
  assert.equal(await once(env, 'k', 'data', work), 2, 'kept under the old counter, never read under the new one');
  assert.equal(await once(env, 'k', 'data', work), 2);
});

test('a number too large for a row of D1 is worked out each time, never kept', async () => {
  const { env, raw } = testDb();
  let worked = 0;
  const big = async () => { worked += 1; return 'x'.repeat(KEPT_AT_MOST); };
  assert.equal((await once(env, 'big', 'data', big)).length, KEPT_AT_MOST);
  assert.equal((await once(env, 'big', 'data', big)).length, KEPT_AT_MOST);
  assert.equal(worked, 2);
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM cached`).get()!.n, 0);
});

/** The owner's step on p_a, Visiting, as the Worker writes a step. */
const STEP_A = `INSERT INTO steps (hunt_id, property_id, step, person_id, at) VALUES ('${OWNER_HUNT}', 'p_a', 'visiting', '${OWNER}', 1)
  ON CONFLICT(hunt_id, property_id) DO UPDATE SET step = excluded.step`;

test('a call that writes what a kept number reads, and does not say so in that call, fails in the tests', async () => {
  const { env, raw } = testDb();
  await homes(env, [['p_a', 'maybe', 60]]);
  await assert.rejects(env.DB.prepare(`UPDATE properties SET price = 1 WHERE id = 'p_a'`).run(), /did not say so in the same call/);
  await assert.rejects(env.DB.batch([env.DB.prepare(`UPDATE verdicts SET score = 1`)]), /did not say so/, 'a batch too');
  await assert.rejects(env.DB.batch([env.DB.prepare(STEP_A)]), new RegExp(String.raw`\(answers of ${OWNER_HUNT}\)`), 'his shortlist is his hunt\'s answers');
  // Said in the same call, it passes; his answers are said by his hunt's counter, or by the data's.
  await env.DB.batch([env.DB.prepare(`UPDATE properties SET price = 2 WHERE id = 'p_a'`), changed(env.DB, 'data')]);
  await env.DB.batch([env.DB.prepare(STEP_A), changed(env.DB, 'data')]);
  await env.DB.batch([env.DB.prepare(STEP_A), changed(env.DB, 'answers', OWNER_HUNT)]);
  // What no kept number reads needs nothing said: his reason for an answer, a note.
  raw.exec(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_a', 1, 1)`);
  await env.DB.prepare(`UPDATE reactions SET reason = 'garden' WHERE property_id = 'p_a'`).run();
  await env.DB.prepare(`INSERT INTO notes (property_id, at, body) VALUES ('p_a', 2, 'a thought')`).run();
  // A test writing by hand says it itself.
  await byHand(env).prepare(`UPDATE properties SET price = 3 WHERE id = 'p_a'`).run();
  raw.exec(`UPDATE properties SET price = 4 WHERE id = 'p_a'`);
});

// ---------------------------------------------------------------- after any write, the next page view

test('Today after a batch of verdicts: the new opportunity is on it, and All homes counts it', async () => {
  const { env } = testDb();
  await homes(env, [['p_a', 'opportunity', 80], ['p_b', 'maybe', 60], ['p_c', 'no', 20]]);
  assert.deepEqual(await today(env), ['p_a', 'p_b']);
  assert.equal(await allCount(env), 1);
  await send(env, { inputs: [INPUT], verdicts: [judged('p_c', 'opportunity', 90)] });
  assert.deepEqual(await today(env), ['p_c', 'p_a', 'p_b'], 'the next view');
  assert.equal(await allCount(env), 2);
  await homes(env, [['p_d', 'opportunity', 85]]);
  assert.deepEqual(await today(env), ['p_c', 'p_d', 'p_a', 'p_b']);
  assert.equal(await allCount(env), 3);
});

test('Today after his answer: Not for me takes the home off it, and Undo puts it back', async () => {
  const { env, raw } = testDb();
  await homes(env, [['p_a', 'opportunity', 80], ['p_b', 'maybe', 60]]);
  assert.deepEqual(await today(env), ['p_a', 'p_b']);
  assert.equal((await tap(env, '/p/p_a/react', { thumb: '-1' })).status, 303);
  assert.deepEqual(await today(env), ['p_b'], 'the next view');
  const at = String((raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_a'`).get() as { at: number }).at);
  assert.equal((await tap(env, '/p/p_a/undo', { at })).status, 303);
  assert.deepEqual(await today(env), ['p_a', 'p_b']);
});

test('Today after a step of his: a home he goes to visit is on his shortlist', async () => {
  const { env } = testDb();
  await homes(env, [['p_a', 'opportunity', 80], ['p_b', 'no', 20]]);
  assert.deepEqual(await shortlist(env), []);
  assert.equal((await tap(env, '/p/p_b/status', { user_status: 'visiting' })).status, 303);
  assert.deepEqual(await shortlist(env), ['p_b'], 'the next view');
  assert.equal((await tap(env, '/p/p_b/status', { user_status: '' })).status, 303);
  assert.deepEqual(await shortlist(env), []);
});

test('a home\'s page after a batch: its score is set among his homes as they are now, its price per m² among the homes priced now', async () => {
  const { env } = testDb();
  await homes(env, [['p_a', 'opportunity', 80], ['p_b', 'maybe', 60]]);
  const against = (page: string) => Number(/Against (\d+) homes? among all homes seen/.exec(page)?.[1]);
  assert.match(await html(env, '/p/p_a'), /Against your 1 other home</);
  assert.equal(against(await html(env, '/p/p_a')), 1);
  await homes(env, [['p_c', 'maybe', 70, { price: 300000 }]]);
  const page = await html(env, '/p/p_a');
  assert.match(page, /Against your 2 other homes</, 'the next view');
  assert.equal(against(page), 2);
  // A price changed by a batch of ads alone moves where this one sits.
  const priced = (p: string) => /<div class="inst"><p class="l"><span>Price per m²<\/span>[\s\S]*?<\/div>/.exec(p)![0];
  const before = priced(page);
  await send(env, { properties: [{ ...home('p_c', { price: 900000 }), number: '3' }], listings: [ad('p_c', 900000)] });
  assert.notEqual(priced(await html(env, '/p/p_a')), before);
});

test('the choices under Where after a batch with a new postcode', async () => {
  const { env } = testDb();
  await homes(env, [['p_a', 'opportunity', 80]]);
  assert.doesNotMatch(await html(env, '/all'), /value="2801"/);
  await homes(env, [['p_b', 'maybe', 60, { postcode: '2801' }]]);
  assert.match(await html(env, '/all'), /value="2801"/, 'the next view');
});

test('Same home? after his answer: the next pair is the next one that waits, and Today says how many wait', async () => {
  const { env, raw } = testDb();
  await homes(env, [['p_a', 'opportunity', 80], ['p_b', 'opportunity', 79], ['p_c', 'maybe', 60], ['p_d', 'maybe', 59]]);
  await send(env, { candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence: null }, { a: 'p_c', b: 'p_d', reason: 'same place', evidence: null }] });
  const pair = (a: string) => Number((raw.prepare(`SELECT id FROM match_candidates WHERE a = ?`).get(a) as { id: number }).id);
  const shown = async () => Number(/<form[^>]*action="\/same\/(\d+)"/.exec(await html(env, '/same'))?.[1] ?? 0);
  assert.equal(await shown(), pair('p_a'));
  assert.match(await html(env, '/'), /Same home\?/);
  const body = new FormData();
  for (const [k, v] of Object.entries({ answer: 'different', pair: String(pair('p_a')), tap: 'tap-00000001' })) body.set(k, v);
  const res = await as(env, `/same/${pair('p_a')}`, { method: 'POST', body, headers: { 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(await shown(), pair('p_c'), 'the next view');
  const body2 = new FormData();
  for (const [k, v] of Object.entries({ answer: 'different', pair: String(pair('p_c')), tap: 'tap-00000002' })) body2.set(k, v);
  assert.equal((await as(env, `/same/${pair('p_c')}`, { method: 'POST', body: body2, headers: { 'sec-fetch-site': 'same-origin', 'x-live': '1' } })).status, 200);
  assert.equal(await shown(), 0, 'none left');
  assert.doesNotMatch((await html(env, '/')).split(/<main class="main"[^>]*>/)[1]!, /Same home\?<\/a>|class="same/, 'and Today has no row for it');
});

test('the map\'s facts after a batch and after his answer', async () => {
  const { env } = testDb();
  const facts = async () => ((await (await as(env, '/search/facts', { headers: { 'sec-fetch-site': 'same-origin' } })).json()) as { postcodes: Record<string, { seen: number; yes: number; no: number; price: number | null; priced: number }> }).postcodes;
  // Seen "in the last 30 days" counts from the site's clock: these runs are an hour ago.
  const recent = Date.now() - HOUR;
  await homes(env, [['p_a', 'opportunity', 80, { price: 300000 }]], recent);
  assert.deepEqual((await facts())['2800'], { seen: 1, yes: 0, no: 0, price: 3000, priced: 1 });
  await homes(env, [['p_b', 'maybe', 60, { price: 500000 }]], recent);
  assert.deepEqual((await facts())['2800'], { seen: 2, yes: 0, no: 0, price: 4000, priced: 2 }, 'the next look');
  assert.equal((await tap(env, '/p/p_b/react', { thumb: '1' })).status, 303);
  assert.deepEqual((await facts())['2800'], { seen: 2, yes: 1, no: 0, price: 4000, priced: 2 }, 'his answer, on the next look');
});
