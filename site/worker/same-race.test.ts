// Races, as a last check. Two or three requests go through the
// Worker's handlers against one database at once, every call to the database delayed by a
// random few milliseconds, as D1's round trips are, so the requests fall between each other's
// reads and writes in every order. After each trial the stored rows are checked against what he
// said. The same races, made the same way every time, are in same-review2.test.ts and
// same-guards.test.ts; this one finds the orders nobody thought of.
//
// RACE_TRIALS sets how many trials a case runs (150 by default).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, ntfyInbox, post, session, T0, testDb, type Made } from './lib/testdb.ts';

ntfyInbox();
const TRIALS = Number(process.env.RACE_TRIALS ?? 150);
const AT_ONCE = 15;      // trials run side by side: each has a database of its own
const HOUR = 3_600_000;
type Env = Made['env'];
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, over: object = {}) => ({ id, postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat: 50.9966, lon: 4.4487,
  type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale', ...over });
const ad = (key: string, property_id: string, data: object = {}, over: object = {}) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: `h-${key}`, row_hash: 'r',
    price: 463000, status: 'for_sale', missed_runs: 0, gone: false, ...over };
};
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...args) as any) });
const all = (raw: any, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...args).map((r: any) => ({ ...r }));
const n = (raw: any, sql: string, ...args: unknown[]) => Number(one(raw, sql, ...args).n);
const pairId = (raw: any, a: string, b: string) => Number(one(raw, `SELECT id FROM match_candidates WHERE a = ? AND b = ?`, ...[a, b].sort()).id);
const where = (raw: any, key: string) => one(raw, `SELECT property_id FROM listings WHERE key = ?`, key).property_id;
const decided = (raw: any, pair: number) => one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided;
const lastClick = (raw: any) => String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);

/** A batch as the run sends it. Told to send it again (409), it does, as the run's own client does. */
async function send(env: Env, body: unknown): Promise<{ status: number; first: number }> {
  let res = await post(env, '/api/ingest', body);
  const first = res.status;
  for (let i = 0; i < 3 && res.status === 409; i++) res = await post(env, '/api/ingest', body);
  return { status: res.status, first };
}
let taps = 0;
async function click(env: Env, path: string, fields: Record<string, string>): Promise<{ status: number }> {
  const body = new FormData();
  for (const [k, v] of Object.entries({ tap: `race-${String(++taps).padStart(8, '0')}`, ...fields })) body.set(k, v);
  const res = await browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  return { status: res.status };
}
const answer = (env: Env, pair: number, value: string, extra: Record<string, string> = {}) => click(env, `/same/${pair}`, { answer: value, ...extra });

async function seed(env: Env, raw: any, ids = ['a', 'b'], candidates: Array<[string, string]> = [['a', 'b']]): Promise<number> {
  const portal = ['site-a', 'site-e', 'site-b', 'site-c'];
  await send(env, { run: run(1), properties: ids.map((x, i) => home(`p_${x}`, { lat: 50.9966 + i / 100000 })), listings: ids.map((x, i) => ad(`${portal[i]}:${x}`, `p_${x}`)) });
  if (candidates.length) await send(env, { run: run(2), candidates: candidates.map(([a, b]) => ({ a: `p_${a}`, b: `p_${b}`, reason: 'same place' })) });
  return candidates.length ? pairId(raw, `p_${candidates[0]![0]}`, `p_${candidates[0]![1]}`) : 0;
}
const joined = async (env: Env, raw: any, ids = ['a', 'b']) => { await seed(env, raw, ids, []); await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] }); };

/** Every call to the database waits a random moment first: the round trip to D1. */
function slow(env: Env, rnd: () => number) {
  const db = env.DB as any;
  const wait = () => new Promise((r) => setTimeout(r, Math.floor(rnd() * 4)));
  const wrap = (st: any): any => ({
    sql: st.sql, args: st.args,
    bind: (...a: unknown[]) => wrap(st.bind(...a)),
    run: async () => { await wait(); return st.run(); },
    first: async (c?: string) => { await wait(); return st.first(c); },
    all: async () => { await wait(); return st.all(); },
  });
  const prepare = db.prepare.bind(db), batch = db.batch.bind(db);
  db.prepare = (sql: string) => wrap(prepare(sql));
  db.batch = async (list: any[]) => { await wait(); return batch(list); };
}
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

/** What must hold whatever happened: no chain of merges, no ad on a home merged away, no home
 *  holding an ad from each side of a pair his word keeps apart, the ads he called the same home
 *  in one home, and every pair saying what his last click on it said. */
function broken(raw: any): string[] {
  const out: string[] = [];
  if (all(raw, `SELECT p.id FROM properties p JOIN properties q ON q.id = p.merged_into WHERE q.merged_into IS NOT NULL`).length) out.push('chain');
  if (all(raw, `SELECT l.key FROM listings l JOIN properties p ON p.id = l.property_id WHERE p.merged_into IS NOT NULL`).length) out.push('an ad on a home merged away');
  for (const d of all(raw, `SELECT id, decided, later_at, apart, ads_a, ads_b FROM match_candidates`)) {
    const at = (keys: string) => (JSON.parse(keys) as string[]).map((k) => where(raw, k)).filter(Boolean);
    const [ha, hb] = [at(d.ads_a), at(d.ads_b)];
    const touch = ha.some((h) => hb.includes(h));
    if (d.apart === 1 && touch) out.push('kept apart by his word, and in one home');
    if (d.decided === 'same' && new Set([...ha, ...hb]).size > 1) out.push('same home by his word, and in two homes');
    const last = all(raw, `SELECT data FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = ? ORDER BY id DESC LIMIT 1`, d.id)[0];
    const said = last ? JSON.parse(last.data).answer : null;
    if (said === 'same' && d.decided !== 'same') out.push('his last click said same home; the pair does not');
    if ((said === 'different' || said === 'separate') && d.decided !== 'different') out.push('his last click said two homes; the pair does not');
    if (said === 'later' && (d.later_at === null || d.apart !== 1)) out.push('his last click set the pair aside; it is not set aside and kept apart');
  }
  return out;
}

type Racer = () => Promise<{ status: number; first?: number }>;

async function trials(name: string, setup: (env: Env, raw: any) => Promise<any>, racers: (env: Env, raw: any, ctx: any) => Racer[],
  extra: (raw: any, ctx: any, got: Array<{ status: number; first?: number }>) => string[] = () => []): Promise<void> {
  const wrong = new Map<string, number>();
  let example = '';
  const one_ = async (i: number) => {
    const { env, raw } = testDb();
    const ctx = await setup(env, raw);
    const rnd = rng(i * 7919 + 13);
    slow(env, rnd);
    const got = await Promise.all(racers(env, raw, ctx).map(async (f) => { await new Promise((r) => setTimeout(r, Math.floor(rnd() * 12))); return f(); }));
    const bad = [...broken(raw), ...extra(raw, ctx, got), ...(got.some((g) => g.status >= 500) ? [`a request failed: ${got.map((g) => g.status).join(',')}`] : [])];
    for (const b of bad) wrong.set(b, (wrong.get(b) ?? 0) + 1);
    if (bad.length && !example) example = `trial ${i}: answers ${got.map((g) => g.status).join(',')}; homes ${all(raw, `SELECT id, merged_into FROM properties ORDER BY id`).map((r: any) => `${r.id}>${r.merged_into ?? '-'}`).join(' ')}; ads ${
      all(raw, `SELECT key, property_id FROM listings ORDER BY key`).map((r: any) => `${r.key}@${r.property_id}`).join(' ')}`;
  };
  for (let from = 0; from < TRIALS; from += AT_ONCE) await Promise.all(Array.from({ length: Math.min(AT_ONCE, TRIALS - from) }, (_, k) => one_(from + k)));
  assert.deepEqual([...wrong], [], `${name}: wrong outcomes in ${TRIALS} trials. ${example}`);
}

/** The run's answer is yes, or (R3, R4b) that the home it merges into was itself merged away by his join; never an error of its own. */
const ran = (got: Array<{ status: number }>, at: number, ok = [200]) => (ok.includes(got[at]!.status) ? [] : [`the run was answered ${got[at]!.status}`]);
const his = (got: Array<{ status: number }>, ...at: number[]) => (at.every((i) => got[i]!.status === 200) ? [] : [`he was answered ${at.map((i) => got[i]!.status).join(',')}`]);

test('R1 the run merges B into A, while he says Two homes on A and B', async () => {
  await trials('R1', async (env, raw) => ({ pair: await seed(env, raw) }),
    (env, raw, c) => [() => send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] }), () => answer(env, c.pair, 'different')],
    (raw, c, got) => [...ran(got, 0), ...his(got, 1), ...(decided(raw, c.pair) === 'different' ? [] : ['his Two homes was not stored'])]);
});

test('R2 the run moves B\'s ad to C by a listing row, while he says Same home on A and B', async () => {
  await trials('R2', async (env, raw) => ({ pair: await seed(env, raw, ['a', 'b', 'c']) }),
    (env, raw, c) => [() => send(env, { run: run(4), listings: [ad('site-e:b', 'p_c')] }), () => answer(env, c.pair, 'same')],
    (raw, c, got) => [...ran(got, 0), ...his(got, 1), ...(decided(raw, c.pair) === 'same' ? [] : ['his Same home was not stored'])]);
});

test('R3 the run merges C into B, while he says Same home on A and B (B goes into A)', async () => {
  await trials('R3', async (env, raw) => ({ pair: await seed(env, raw, ['a', 'b', 'c']) }),
    (env, raw, c) => [() => send(env, { run: run(4), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] }), () => answer(env, c.pair, 'same')],
    (raw, c, got) => [...ran(got, 0, [200, 400]), ...his(got, 1), ...(decided(raw, c.pair) === 'same' ? [] : ['his Same home was not stored'])]);
});

test('R4 the run sends B\'s ad again under A (a price), while he says Not this home on it', async () => {
  await trials('R4', async (env, raw) => { await joined(env, raw); return {}; },
    (env) => [() => send(env, { run: run(5), listings: [ad('site-e:b', 'p_a', {}, { price: 458000 })] }), () => click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })],
    (raw, c, got) => [...ran(got, 0), ...his(got, 1), ...(where(raw, 'site-e:b') === 'p_b' ? [] : ['he took the ad out, and it is not out'])]);
});

test('R4b the reverse: with A and C two homes, the run merges C into B while he says Same home on A and B', async () => {
  await trials('R4b', async (env, raw) => { await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['a', 'c']]); await answer(env, pairId(raw, 'p_a', 'p_c'), 'different'); return { ab: pairId(raw, 'p_a', 'p_b') }; },
    (env, raw, c) => [() => send(env, { run: run(4), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] }), () => answer(env, c.ab, 'same')],
    (raw, c, got) => [...ran(got, 0, [200, 400]), ...his(got, 1), ...(where(raw, 'site-a:a') === where(raw, 'site-b:c') ? ['A and C are one home'] : [])]);
});

test('R4c the run merges B into A, while he says Not sure on A and B', async () => {
  await trials('R4c', async (env, raw) => ({ pair: await seed(env, raw) }),
    (env, raw, c) => [() => send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] }), () => answer(env, c.pair, 'later')],
    (raw, c, got) => [...ran(got, 0), ...his(got, 1)]);
});

test('R5 two tabs: Same home and Two homes on the same pair', async () => {
  await trials('R5', async (env, raw) => ({ pair: await seed(env, raw) }),
    (env, raw, c) => [() => answer(env, c.pair, 'same'), () => answer(env, c.pair, 'different')],
    (raw, c, got) => { const d = decided(raw, c.pair); const together = where(raw, 'site-a:a') === where(raw, 'site-e:b');
      return [...his(got, 0, 1), ...((d === 'same') !== together ? [`decided ${d}, and in one home: ${together}`] : [])]; });
});

test('R6 a double tap with two tap ids: Same home twice is one click and one join', async () => {
  await trials('R6', async (env, raw) => ({ pair: await seed(env, raw) }),
    (env, raw, c) => [() => answer(env, c.pair, 'same'), () => answer(env, c.pair, 'same')],
    (raw, c, got) => { const j = n(raw, `SELECT COUNT(*) AS n FROM joins WHERE kind = 'join'`); const a = n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`);
      return [...his(got, 0, 1), ...(j !== 1 || a !== 1 ? [`${j} joins, ${a} clicks`] : [])]; });
});

test('R7 a double tap with one tap id: Same home twice', async () => {
  await trials('R7', async (env, raw) => ({ pair: await seed(env, raw), tap: `dbl-${Math.random().toString(36).slice(2, 12)}xx` }),
    (env, raw, c) => [() => answer(env, c.pair, 'same', { tap: c.tap }), () => answer(env, c.pair, 'same', { tap: c.tap })],
    (raw, c, got) => { const j = n(raw, `SELECT COUNT(*) AS n FROM joins WHERE kind = 'join'`); const a = n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`);
      return [...his(got, 0, 1), ...(j !== 1 || a !== 1 ? [`${j} joins, ${a} clicks`] : [])]; });
});

test('R8 Not this home, and the same Not this home from a second tab', async () => {
  await trials('R8', async (env, raw) => { await joined(env, raw); return {}; },
    (env) => [() => click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' }), () => click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' })],
    (raw, c, got) => { const j = n(raw, `SELECT COUNT(*) AS n FROM joins WHERE kind = 'apart'`); const a = n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`);
      return [...his(got, 0, 1), ...(j !== 1 || a !== 1 ? [`${j} taken apart, ${a} clicks`] : [])]; });
});

test('R9 three tabs: Same home on A and B, on B and C, on A and C', async () => {
  await trials('R9', async (env, raw) => { await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]); return {}; },
    (env, raw) => [() => answer(env, pairId(raw, 'p_a', 'p_b'), 'same'), () => answer(env, pairId(raw, 'p_b', 'p_c'), 'same'), () => answer(env, pairId(raw, 'p_a', 'p_c'), 'same')],
    (raw, c, got) => [...his(got, 0, 1, 2), ...(new Set(['site-a:a', 'site-e:b', 'site-b:c'].map((k) => where(raw, k))).size === 1 ? [] : ['three Same homes, and not one home'])]);
});

test('R10 Undo of Not this home, while the run merges the home it was taken from into C', async () => {
  await trials('R10', async (env, raw) => { await joined(env, raw, ['a', 'b', 'c']); await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' }); return { undoes: lastClick(raw), pair: pairId(raw, 'p_a', 'p_b') }; },
    (env, raw, c) => [() => answer(env, c.pair, 'undo', { undoes: c.undoes, from: 'home', home: 'p_a' }), () => send(env, { run: run(5), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] })],
    (raw, c, got) => [...his(got, 0), ...ran(got, 1)]);
});
