// The pairs the run settles. When the run's rules get
// stronger, a pair they could not settle once, a question for him on Same home?, they may
// settle as two homes by a hard fact (another energy use, another number of bedrooms, living areas
// more than 15% apart). The run says so in the `settled` part of a batch, and such a pair stops
// waiting for him; `rule: null` asks him again. It never touches a pair he answered, set aside or
// opened. And a pair waits only while both of its homes are for sale: one with a side gone or
// under option is not worth his time. Everything goes through the Worker, on real SQL.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, ntfyInbox, post, session, T0, testDb } from './lib/testdb.ts';
import { waitingIds } from './same.ts';

ntfyInbox();
const HOUR = 3_600_000;
type Env = Parameters<typeof post>[0];
/** Run n, started n hours after T0 and finished a minute later. */
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, over: object = {}) => ({ id, postcode: '2800', street: 'Modelstraat', number: id.slice(2), type: 'apartment',
  bedrooms: 2, living_m2: 90, price: 300000, status: 'for_sale', ...over });
const ad = (key: string, property_id: string, over: object = {}) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://x/${source_id}`, data: { postcode: '2800', type: 'apartment', bedrooms: 2 },
    hash: 'h', row_hash: 'r', price: 300000, status: 'for_sale', missed_runs: 0, gone: false, ...over };
};
const send = async (env: Env, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return JSON.parse(text);
};
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...args) as any) });
const settledOf = (raw: any, id: number) => one(raw, `SELECT settled FROM match_candidates WHERE id = ?`, id).settled;
const pairId = (raw: any, a: string, b: string) => Number(one(raw, `SELECT id FROM match_candidates WHERE a = ? AND b = ?`, a, b).id);
const candidates = async (env: Env) => ((await (await get(env, '/api/state?kind=candidates')).json()) as any).rows as any[];

let taps = 0;
async function click(env: Env, path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ tap: `set-${String(++taps).padStart(8, '0')}`, ...fields })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
}
const answer = async (env: Env, pair: number, value: string, extra: Record<string, string> = {}) =>
  assert.equal((await click(env, `/same/${pair}`, { answer: value, ...extra })).status, 200);
const lastClick = (raw: any) => String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);
const page = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();

/** Homes p_1 … p_{2n}, one ad each, and the pairs (p_1, p_2), (p_3, p_4) …, the oldest first: the
 *  questions the rules could not settle. */
async function world(n = 1) {
  const made = testDb();
  const ids = Array.from({ length: 2 * n }, (_, i) => `p_${i + 1}`);
  await send(made.env, { run: run(1), properties: ids.map((id) => home(id)), listings: ids.map((id) => ad(`site-a:${id.slice(2)}`, id)) });
  for (let i = 0; i < n; i++) await send(made.env, { run: run(2 + i), candidates: [{ a: ids[2 * i], b: ids[2 * i + 1], reason: 'same place' }] });
  return { ...made, pairs: Array.from({ length: n }, (_, i) => pairId(made.raw, ids[2 * i]!, ids[2 * i + 1]!)) };
}

// ---------------------------------------------------------------- the run settles a question

test('a pair the run settles leaves his stack; settled with no rule, it waits again', async () => {
  const { env, raw, pairs: [pair] } = await world();
  assert.deepEqual(await waitingIds(env), [pair]);
  const res = await send(env, { run: run(5), settled: [{ a: 'p_2', b: 'p_1', rule: 'energy use' }] });   // either way round
  assert.equal(res.counts.settled, 1);
  assert.equal(settledOf(raw, pair!), 'energy use');
  assert.deepEqual(await waitingIds(env), [], 'out of the stack');
  assert.match(await page(env, '/same'), /Nothing left to check/);
  await send(env, { run: run(5), settled: [{ a: 'p_2', b: 'p_1', rule: 'energy use' }] });
  assert.equal(settledOf(raw, pair!), 'energy use', 'the same batch twice lands where it landed');
  await send(env, { run: run(6), settled: [{ a: 'p_1', b: 'p_2', rule: null }] });
  assert.equal(settledOf(raw, pair!), null);
  assert.deepEqual(await waitingIds(env), [pair], 'a question again');
});

test('the run never settles or re-opens a pair he answered, set aside or opened', async () => {
  const { env, raw, pairs } = await world(4);
  const [different, later, undone, open] = pairs as [number, number, number, number];
  await answer(env, different, 'different');
  await answer(env, later, 'later');
  await answer(env, undone, 'different');
  await answer(env, undone, 'undo', { undoes: lastClick(raw) });       // his answer taken back: decided nothing, but his
  assert.equal(one(raw, `SELECT decided, his_at IS NOT NULL AS his FROM match_candidates WHERE id = ?`, undone).his, 1);
  const all = [['p_1', 'p_2'], ['p_3', 'p_4'], ['p_5', 'p_6'], ['p_7', 'p_8']];
  await send(env, { run: run(9), settled: all.map(([a, b]) => ({ a, b, rule: 'bedrooms' })) });
  assert.deepEqual(pairs.map((p) => settledOf(raw, p)), [null, null, null, 'bedrooms'], 'only the pair he never touched');
  // And what the run settled before he opened it stays as it is: no rule of the run re-opens it.
  await answer(env, open, 'later');
  await send(env, { run: run(10), settled: [{ a: 'p_7', b: 'p_8', rule: null }] });
  assert.equal(settledOf(raw, open), 'bedrooms');
  const rows = await candidates(env);
  assert.deepEqual(rows.map((r) => [r.id, r.settled, r.his]), [[different, null, true], [later, null, true], [undone, null, true], [open, 'bedrooms', true]]);
});

test('a pair raised under a home since joined into another is settled by the homes it is between now', async () => {
  const { env, raw, pairs: [pair] } = await world();
  await send(env, { run: run(5), properties: [home('p_3')], listings: [ad('site-a:3', 'p_3')] });
  await send(env, { run: run(6), merges: [{ from: 'p_2', into: 'p_3', rule: 'photos' }] });
  assert.deepEqual((await candidates(env)).map((r) => [r.a, r.b, r.settled]), [['p_1', 'p_3', null]], 'as the run is told it');
  await send(env, { run: run(7), settled: [{ a: 'p_3', b: 'p_1', rule: 'other bedrooms' }] });
  assert.equal(settledOf(raw, pair!), 'other bedrooms');
  assert.deepEqual(await waitingIds(env), []);
});

test('a pair the site does not hold is no error, and changes nothing', async () => {
  const { env, raw, pairs: [pair] } = await world();
  await send(env, { run: run(5), properties: [home('p_3')] });
  const res = await send(env, { run: run(6), settled: [{ a: 'p_1', b: 'p_3', rule: 'living area' }, { a: 'p_x', b: 'p_y', rule: 'living area' }] });
  assert.equal(res.counts.settled, 2);
  assert.deepEqual(raw.prepare(`SELECT id, settled FROM match_candidates`).all().map((r: any) => ({ ...r })), [{ id: pair, settled: null }]);
});

test('a settled pair in another shape is refused, naming what, and nothing of the batch is stored', async () => {
  const { env, raw, pairs: [pair] } = await world();
  const refused = async (row: unknown, said: RegExp) =>
    assert.match((await send(env, { run: run(5), properties: [home('p_9')], settled: [{ a: 'p_1', b: 'p_2', rule: 'energy use' }, row] }, 400)).error, said);
  await refused({ a: 'p_1', b: 'p_2', rule: 'bedrooms', decided: 'different' }, /settled 2: "decided" is not part of it; only you can decide a pair/);
  await refused({ a: 'p_1', b: 'p_2', rule: 'bedrooms', reason: 'two homes' }, /settled 2: "reason" is not part of it/);
  await refused({ a: 'p_1', b: 'p_2' }, /settled p_1, p_2: "rule" must be the rule's name, 1 to 60 characters, or null/);
  await refused({ a: 'p_1', b: 'p_2', rule: '' }, /"rule" must be the rule's name/);
  await refused({ a: 'p_1', b: 'p_2', rule: 'x'.repeat(61) }, /"rule" must be the rule's name/);
  await refused({ a: 'p_1', b: 'p_2', rule: 3 }, /"rule" must be the rule's name/);
  await refused({ a: 'p_1', b: 'p_1', rule: 'bedrooms' }, /settled 2: p_1 cannot be a pair with itself/);
  await refused({ a: 'p_1', rule: 'bedrooms' }, /settled 2: "b" is missing/);
  await refused({ a: 'p 1', b: 'p_2', rule: 'bedrooms' }, /settled 2: "a" may hold only letters/);
  await refused('p_1', /"settled" holds something that is not an object/);
  assert.match((await send(env, { run: run(5), settled: { a: 'p_1', b: 'p_2', rule: 'bedrooms' } }, 400)).error, /"settled" must be a list/);
  assert.equal(settledOf(raw, pair!), null);
  assert.equal(one(raw, `SELECT COUNT(*) AS n FROM properties WHERE id = 'p_9'`).n, 0);
  await send(env, { run: run(5), settled: [{ a: 'p_1', b: 'p_2', rule: 'x'.repeat(60) }] });
  assert.equal(settledOf(raw, pair!), 'x'.repeat(60), 'a rule of 60 characters');
});

// ---------------------------------------------------------------- a pair worth asking

test('a pair with a side gone or under option does not wait, and waits again once that home is for sale again', async () => {
  const { env, raw, pairs: [first, second] } = await world(2);
  assert.deepEqual(await waitingIds(env), [first, second]);
  await send(env, { run: run(5), missed: [{ key: 'site-a:2', property_id: 'p_2', missed_runs: 0, status: 'under_option' }] });
  assert.deepEqual(await waitingIds(env), [second], 'a side under option');
  await send(env, { run: run(6), missed: [{ key: 'site-a:3', property_id: 'p_3', missed_runs: 3, gone: 'missing' }] });
  assert.equal(one(raw, `SELECT status FROM properties WHERE id = 'p_3'`).status, 'gone');
  assert.deepEqual(await waitingIds(env), [], 'a side gone');
  assert.match(await page(env, '/same'), /Nothing left to check/);
  await send(env, { run: run(7), listings: [ad('site-a:2', 'p_2')] });
  assert.deepEqual(await waitingIds(env), [first]);
  await send(env, { run: run(8), listings: [ad('site-a:3', 'p_3')] });   // its ad back: the home is for sale again
  assert.equal(one(raw, `SELECT status FROM properties WHERE id = 'p_3'`).status, 'for_sale');
  assert.deepEqual(await waitingIds(env), [first, second]);
});

// ---------------------------------------------------------------- what the run reads

test('the run reads every pair, more than a thousand, each with the rule it settled it by and whether he touched it', async () => {
  const { env, raw } = testDb();
  const N = 1_050;
  const h = raw.prepare(`INSERT INTO properties (id, postcode, price, first_seen, last_seen) VALUES (?, '2800', 300000, 1000, 1000)`);
  const m = raw.prepare(`INSERT INTO match_candidates (a, b, reason, at) VALUES (?, ?, 'same place', ?)`);
  const ids = (i: number) => [`p_${String(i).padStart(4, '0')}a`, `p_${String(i).padStart(4, '0')}b`] as const;
  for (let i = 0; i < N; i++) { const [a, b] = ids(i); h.run(a); h.run(b); m.run(a, b, 1_000 + i); }
  raw.exec(`UPDATE match_candidates SET settled = 'energy use' WHERE a = 'p_0000a'`);
  raw.exec(`UPDATE match_candidates SET his_at = 5 WHERE a = 'p_0001a'`);
  const rows = await candidates(env);
  assert.equal(rows.length, N, 'every pair');
  assert.deepEqual(rows[0], { id: 1, a: 'p_0000a', b: 'p_0000b', reason: 'same place', decided: null, decided_at: null, apart: false, evidence: null,
    settled: 'energy use', his: false, moved: false });
  assert.deepEqual([rows[1].settled, rows[1].his], [null, true]);
  assert.deepEqual(rows.slice(2).filter((r) => r.settled !== null || r.his !== false), []);
});

test('a question whose ads a join has moved waits no more, is said to have moved, and gives way to the one asked anew', async () => {
  const { env, raw, pairs: [first] } = await world(2);
  await send(env, { run: run(9), merges: [{ from: 'p_2', into: 'p_4', rule: 'photos' }] });
  assert.deepEqual((await waitingIds(env)).includes(first!), false, 'p_1 and p_2, as it was asked, is gone');
  const between = async () => (await candidates(env)).filter((r) => r.a === 'p_1').map((r) => [r.b, r.moved, r.his]);
  assert.deepEqual(await between(), [['p_4', true, false]]);
  await send(env, { run: run(10), candidates: [{ a: 'p_1', b: 'p_4', reason: 'same place' }] });
  assert.deepEqual(await between(), [['p_4', false, false]], 'the one that waits is the one the run reads');
  assert.ok((await waitingIds(env)).includes(pairId(raw, 'p_1', 'p_4')));
  raw.exec(`UPDATE match_candidates SET his_at = 5 WHERE a = 'p_1' AND b = 'p_2'`);
  assert.equal((await candidates(env)).filter((r) => r.a === 'p_1' && r.moved).length, 0, 'one he has said something about holds wherever its ads go');
});

/** Whether the run asks a question its rules raise between x and y, as house/dedupe.py new_pairs decides it. */
const asks = async (env: Env, x: string, y: string) => !(await candidates(env)).some((r) => !r.moved && [r.a, r.b].sort().join() === [x, y].sort().join());

test('his word on two homes stands in the way of an older question a join brings to them: it is not sent run after run', async () => {
  for (const word of ['different', 'later']) {
    const { env, raw } = await world(2);
    await send(env, { run: run(5), candidates: [{ a: 'p_1', b: 'p_4', reason: 'same place' }] });
    await answer(env, pairId(raw, 'p_1', 'p_4'), word);
    await send(env, { run: run(6), properties: [home('p_9')], listings: [ad('site-a:44', 'p_4'), ad('site-a:4', 'p_9')] });
    await send(env, { run: run(7), merges: [{ from: 'p_2', into: 'p_4', rule: 'photos' }] });
    assert.equal(await asks(env, 'p_1', 'p_4'), false, word);
  }
});

test('a question that lost one ad of a side no longer waits, and is asked anew about the ads that are there', async () => {
  const { env, raw } = await world(1);
  await send(env, { run: run(4), listings: [ad('site-a:22', 'p_2')], properties: [home('p_9')], candidates: [{ a: 'p_1', b: 'p_2', reason: 'same place' }] });
  assert.equal(one(raw, `SELECT ads_b FROM match_candidates`).ads_b, '["site-a:2","site-a:22"]');
  assert.equal(await asks(env, 'p_1', 'p_2'), false);
  await send(env, { run: run(5), listings: [ad('site-a:22', 'p_9')] });
  assert.deepEqual([await waitingIds(env), await asks(env, 'p_1', 'p_2')], [[], true]);
  await send(env, { run: run(6), candidates: [{ a: 'p_1', b: 'p_2', reason: 'same place' }] });
  assert.deepEqual([(await waitingIds(env)).length, await asks(env, 'p_1', 'p_2')], [1, false], 'once, and it waits for him again');
});
