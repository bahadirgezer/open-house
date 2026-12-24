// The lists while a run works. A run writes about every 45 seconds, for hours, and each time what the pages
// keep once per change (lib/cache.ts) was worked out anew at the next view: about a hundred thousand rows a view, of the five
// million the database may read a day. So while it works, its writes reach the lists every 15 minutes at most; when its
// judges are done, when it ends, and when it joins two homes or settles that two are not one, at once. What he answers
// himself shows at once, as ever.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { cron } from './push.ts';
import { BEHIND_AT_MOST } from './lib/cache.ts';
import { waitingIds } from './same.ts';
import { browse, INPUT, ntfyInbox, post, session, testDb, verdict } from './lib/testdb.ts';

ntfyInbox();
type Env = Parameters<typeof post>[0];
const MIN = 60_000, HOUR = 60 * MIN;
const NOON = Date.UTC(2026, 11, 24, 11, 0);

/** The site's clock reads `at` until it is set again. */
const clocked = (t: TestContext) => { let now = NOON; t.mock.method(Date, 'now', () => now); return (at: number) => { now = at; }; };

let runs = 0;
const begun = () => ({ id: `r_l${++runs}`, kind: 'normal', started: NOON - HOUR, status: 'running' });
let numbers = 0;
const home = (id: string) => ({ id, postcode: '2800', street: 'Teststraat', number: String(++numbers), box: null, lat: 51.0065 + numbers / 1000, lon: 4.4686, type: 'apartment',
  bedrooms: 2, living_m2: 97, plot_m2: null, price: 417_000, status: 'for_sale', main_photo: null });
const ad = (id: string) => ({ key: `site-a:${id.slice(2)}`, property_id: id, source: 'site-a', source_id: id.slice(2), url: `https://x/${id}`, data: { photos: [] },
  hash: `h${id}`, row_hash: `r${id}`, price: 417_000, status: 'for_sale', missed_runs: 0, gone: false });

async function send(env: Env, body: Record<string, unknown>): Promise<void> {
  const res = await post(env, '/api/ingest', body);
  assert.equal(res.status, 200, await res.clone().text());
}
/** One batch of `run`: these homes, each judged an opportunity. */
const judged = (env: Env, run: object, ...ids: string[]) => send(env, { run, inputs: [INPUT], properties: ids.map(home), listings: ids.map(ad),
  verdicts: ids.map((id) => verdict({ property_id: id, stage: 'assess', tier: 'opportunity', score: 70, why: `why ${id}` })) });

const as = async (env: Env, path: string, init: RequestInit = {}) => browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
/** How many opportunities All homes says there are, as his page counts them. */
const said = async (env: Env) => ((await (await as(env, '/all/count?tier=opportunity')).json()) as { n: number }).n;

test('while a run works its homes reach the lists within 15 minutes, all at once, and not batch by batch', async (t) => {
  const { env } = testDb(), clock = clocked(t), run = begun();
  assert.equal(BEHIND_AT_MOST, 15 * MIN);
  await judged(env, run, 'p_a');
  assert.equal(await said(env), 1, 'the first after a quiet while shows at once');
  clock(NOON + 1 * MIN);
  await judged(env, run, 'p_b');
  assert.equal(await said(env), 1);
  clock(NOON + 14 * MIN);
  await judged(env, run, 'p_c');
  assert.equal(await said(env), 1, 'still the list of 14 minutes ago');
  clock(NOON + 15 * MIN);
  await judged(env, run, 'p_d');
  assert.equal(await said(env), 4, 'every home it wrote until now');
  clock(NOON + 16 * MIN);
  await judged(env, run, 'p_e');
  assert.equal(await said(env), 4, 'and 15 minutes again');
});

test('a batch that writes no homes brings what waits, once 15 minutes have passed', async (t) => {
  const { env, raw } = testDb(), clock = clocked(t), run = begun();
  await judged(env, run, 'p_a');
  assert.equal(await said(env), 1, 'looked at, so kept: a list nobody has looked at since is worked out with all there is');
  clock(NOON + 5 * MIN);
  await judged(env, run, 'p_b');
  clock(NOON + 14 * MIN);
  await send(env, { run });
  assert.equal(await said(env), 1);
  clock(NOON + 20 * MIN);
  await send(env, { run });
  assert.equal(await said(env), 2);
  const counter = () => (raw.prepare('SELECT data FROM data_version').get() as { data: number }).data, was = counter();
  clock(NOON + 60 * MIN);
  await send(env, { run });
  assert.equal(counter(), was, 'nothing waits: nothing is worked out anew');
});

test('the lists are up to date the moment a run says its judges are done, and when it ends', async (t) => {
  const { env, raw } = testDb(), clock = clocked(t), run = begun();
  await judged(env, run, 'p_a');
  assert.equal(await said(env), 1);
  clock(NOON + 1 * MIN);
  await judged(env, run, 'p_b');
  assert.equal(await said(env), 1);
  await send(env, { run: { ...run, judged: true } });
  assert.equal(await said(env), 2, 'its judges are done, and its homes are told of now');
  clock(NOON + 2 * MIN);
  await judged(env, run, 'p_c');
  assert.equal(await said(env), 2);
  await send(env, { run: { ...run, status: 'failed', finished: NOON + 3 * MIN } });
  assert.equal(await said(env), 3, 'however it ended');
  const counter = () => (raw.prepare('SELECT data FROM data_version').get() as { data: number }).data, was = counter();
  await send(env, { run: { ...run, status: 'failed', finished: NOON + 3 * MIN } });
  assert.equal(counter(), was, 'the end said again: nothing is worked out anew');
});

test('a run of one batch, done as it is sent, shows at once', async (t) => {
  const { env } = testDb(), clock = clocked(t);
  await judged(env, { ...begun(), status: 'done', finished: NOON }, 'p_a');
  clock(NOON + 1 * MIN);
  await judged(env, { ...begun(), status: 'done', finished: NOON + 1 * MIN }, 'p_b');
  assert.equal(await said(env), 2);
});

test('a home the run joins into another leaves the lists at once: no list names a home that is no more', async (t) => {
  const { env } = testDb(), clock = clocked(t), run = begun();
  await judged(env, run, 'p_a', 'p_b', 'p_c');
  assert.equal(await said(env), 3);
  clock(NOON + 1 * MIN);
  await send(env, { run, merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.equal(await said(env), 2);
});

test('what he answers during a run shows at once, with what the run wrote before it', async (t) => {
  const { env } = testDb(), clock = clocked(t), run = begun();
  await judged(env, run, 'p_a', 'p_b');
  const today = async () => [...new Set([...(await (await as(env, '/')).text()).matchAll(/<li class="row[^"]*"><a href="\/\?p=(p_[a-z0-9_]+)"/g)].map((m) => m[1]!))].sort();
  assert.deepEqual(await today(), ['p_a', 'p_b']);
  clock(NOON + 1 * MIN);
  await judged(env, run, 'p_c');
  assert.deepEqual(await today(), ['p_a', 'p_b']);
  const res = await as(env, '/p/p_a/react', { method: 'POST', body: new URLSearchParams({ thumb: '-1' }) });
  assert.ok(res.status < 400, `${res.status} ${await res.clone().text()}`);
  assert.deepEqual(await today(), ['p_b', 'p_c']);
});

test('the hourly check brings all that waits, however lately the lists moved: what a run left that stopped without a word waits an hour at most', async (t) => {
  const { env, raw } = testDb(), clock = clocked(t), run = begun();
  await judged(env, run, 'p_a');
  assert.equal(await said(env), 1);
  clock(NOON + 1 * MIN);
  await judged(env, run, 'p_b');
  clock(NOON + 2 * MIN);
  await cron(env, Date.now());
  assert.equal(await said(env), 2, 'not the next check, an hour on');
  const counter = () => (raw.prepare('SELECT data FROM data_version').get() as { data: number }).data, was = counter();
  clock(NOON + 62 * MIN);
  await cron(env, Date.now());
  assert.equal(counter(), was, 'nothing waits: nothing is worked out anew');
});

/** Two homes, and the question whether they are one. */
async function asked(env: Env, run: object): Promise<{ homes: ReturnType<typeof home>[]; pair: number }> {
  const homes = ['p_a', 'p_b'].map(home);
  await send(env, { run, properties: homes, listings: ['p_a', 'p_b'].map(ad), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
  const ids = await waitingIds(env);
  assert.equal(ids.length, 1);
  return { homes, pair: ids[0]! };
}

test('a pair the run settles as two homes is his question no more from that very batch, and is again when it is asked anew', async (t) => {
  const { env } = testDb(), clock = clocked(t), run = begun(), { pair } = await asked(env, run);
  const stack = async () => (await as(env, '/same')).text();
  assert.match(await stack(), /Are these two ads for the same home\?/);
  clock(NOON + 1 * MIN);
  await send(env, { run, settled: [{ a: 'p_a', b: 'p_b', rule: 'energy use' }] });
  assert.match(await stack(), /Nothing left to check/, 'or his answer would join what the facts keep apart');
  clock(NOON + 2 * MIN);
  await send(env, { run, settled: [{ a: 'p_a', b: 'p_b', rule: null }] });
  assert.deepEqual(await waitingIds(env), [pair]);
});

test('the facts of a pair he was not sure of, changed batch after batch, move the lists no more often than anything else a run writes', async (t) => {
  const { env, raw } = testDb(), clock = clocked(t), run = begun(), { homes: [a], pair } = await asked(env, run);
  const body = new FormData();
  for (const [k, v] of Object.entries({ answer: 'later', tap: 'later-000001' })) body.set(k, v);
  assert.equal((await as(env, `/same/${pair}`, { method: 'POST', body, headers: { 'sec-fetch-site': 'same-origin', 'x-live': '1' } })).status, 200);
  assert.deepEqual(await waitingIds(env), [], 'set aside');
  const now = () => ({ ...(raw.prepare('SELECT data, (SELECT facts IS NOT later_facts FROM match_candidates) AS changed FROM data_version').get() as { data: number; changed: number }) });
  const was = now();
  assert.equal(was.changed, 0);
  for (let k = 1; k <= 5; k++) {
    clock(NOON + k * MIN);
    await send(env, { run, properties: [{ ...a, price: 417_000 - 1000 * k }] });
  }
  assert.deepEqual(now(), { data: was.data, changed: 1 }, 'other facts than he was shown, and no list worked out anew for them yet');
  clock(NOON + 15 * MIN);
  await send(env, { run });
  assert.deepEqual(await waitingIds(env), [pair], 'asked again, with everything else that waited');
});
