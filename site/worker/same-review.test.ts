// The same-home question,
// through POST /api/ingest and the page routes, on real SQL. What he says is never changed by
// a machine; one home per address holds through a join and its undoing; a click does what it
// says and no more. His answer is about ads (same-review2.test.ts),
// and what of a batch goes against it is held, not refused: the tests here say so.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, ntfyInbox, post, session, stepNow, STEPS_BY_HOME, T0, testDb, whoOf } from './lib/testdb.ts';
import { propertyView } from './store.ts';
import { extrasFor } from './pages/property.ts';
import { OWNER_HUNT } from './people.ts';

ntfyInbox();
const HOUR = 3_600_000;
type Env = Parameters<typeof post>[0];
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, over: object = {}) => ({ id, postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat: 50.9966, lon: 4.4487,
  type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale', ...over });
const ad = (key: string, property_id: string, data: object = {}, over: object = {}) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: `h-${key}`, row_hash: 'r',
    price: 463000, status: 'for_sale', missed_runs: 0, gone: false, ...over };
};
const PICS = (who: string) => ['1', '2', '3'].map((f) => `https://img.test/${who}/${f}.jpg`);

const send = async (env: Env, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return res.status === 200 ? JSON.parse(text) : text;
};
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...args) as any) });
const all = (raw: any, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...args).map((r: any) => ({ ...r }));
const n = (raw: any, sql: string, ...args: unknown[]) => Number(one(raw, sql, ...args).n);
const pairId = (raw: any, a: string, b: string) => Number(one(raw, `SELECT id FROM match_candidates WHERE a = ? AND b = ?`, ...[a, b].sort()).id);
const where = (raw: any, key: string) => one(raw, `SELECT property_id FROM listings WHERE key = ?`, key).property_id;
const into = (raw: any, id: string) => one(raw, `SELECT merged_into FROM properties WHERE id = ?`, id).merged_into;

let taps = 0;
const tap = () => `rev-${String(++taps).padStart(8, '0')}`;
async function click(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ tap: tap(), ...fields })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const answer = (env: Env, pair: number, value: string, extra: Record<string, string> = {}, live = true) => click(env, `/same/${pair}`, { answer: value, ...extra }, live);
const page = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const main = (html: string) => html.split(/<main class="main"[^>]*>/)[1]!.split('</main>')[0]!;
const lastClick = (raw: any) => String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);

/** Homes p_a, p_b (and more), one ad each on its own portal, and the pair the rules were unsure of. */
async function seed(env: Env, raw: any, ids = ['a', 'b'], candidates: Array<[string, string]> = [['a', 'b']], over: Record<string, object> = {}) {
  const portal = ['site-a', 'site-e', 'site-b', 'site-c'];
  await send(env, { run: run(1), properties: ids.map((x, i) => home(`p_${x}`, { lat: 50.9966 + i / 100000, ...over[x] })),
    listings: ids.map((x, i) => ad(`${portal[i]}:${x}`, `p_${x}`, { photos: PICS(x), agency: 'MODÉLA' })) });
  if (candidates.length) await send(env, { run: run(2), candidates: candidates.map(([a, b]) => ({ a: `p_${a}`, b: `p_${b}`, reason: 'same place' })) });
  return candidates.length ? pairId(raw, `p_${candidates[0]![0]}`, `p_${candidates[0]![1]}`) : 0;
}

/** What another tab, or the run, does between a tap's read and its write: `change` runs once,
 *  just before the first write of his that carries a guard, and is finished before that write. */
function meanwhile(env: Env, change: () => Promise<unknown>) {
  const db = env.DB as unknown as { batch: (list: Array<{ sql: string }>) => Promise<unknown> };
  const batch = db.batch.bind(db);
  let done = false;
  db.batch = async (list) => {
    if (!done && list.some((st) => /INSERT INTO same_guard/.test(st.sql))) { done = true; await change(); }
    return batch(list);
  };
}
const decided = (raw: any, pair: number) => one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided;

// ---------------------------------------------------------------- 1. a listing row cannot undo his answer

test('1. after Two homes on a join of the rules, a listing row cannot put the ad back in the other home', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200);
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  const pair = pairId(raw, 'p_a', 'p_b');
  const merged = await send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.deepEqual(merged.held.map((h: any) => [h.kind, h.from, h.into, h.pair, h.his]), [['merge', 'p_b', 'p_a', pair, 'different']]);
  assert.equal(into(raw, 'p_b'), null);
  const said = await send(env, { run: run(4), properties: [home('p_a', { price: 1 })], listings: [ad('site-e:b', 'p_a')] });
  assert.deepEqual(said.held.map((h: any) => [h.kind, h.key, h.property_id, h.wanted, h.pair]), [['listing', 'site-e:b', 'p_b', 'p_a', pair]], 'names the listing and the pair');
  assert.match(said.held[0].reason, /two homes/i, 'names his answer');
  assert.equal(where(raw, 'site-e:b'), 'p_b', 'the ad stays where he put it');
  assert.equal(one(raw, `SELECT price FROM properties WHERE id = 'p_a'`).price, 1, 'the rest of the batch is stored');
  // The ad under its own home is an ordinary row.
  const own = await send(env, { run: run(5), listings: [ad('site-e:b', 'p_b', { photos: PICS('b') }, { price: 458000 })] });
  assert.deepEqual(own.held, []);
  assert.equal(one(raw, `SELECT price FROM listings WHERE key = 'site-e:b'`).price, 458000);
});

test('1. after Same home, a listing row under another home cannot pull the ad out again', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  assert.equal((await answer(env, pair, 'same')).status, 200);
  assert.equal(where(raw, 'site-e:b'), 'p_a');
  const said = await send(env, { run: run(4), properties: [home('p_n', { lat: 51.0365 })], listings: [ad('site-e:b', 'p_n')] });
  assert.deepEqual(said.held.map((h: any) => [h.kind, h.key, h.property_id, h.pair, h.his]), [['listing', 'site-e:b', 'p_a', pair, 'same']]);
  assert.match(said.held[0].reason, /same home/i);
  assert.equal(where(raw, 'site-e:b'), 'p_a');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE id = 'p_n'`), 1, 'the rest of the batch is stored');
  assert.match(main(await page(env, '/same/answers')), /Same home<a href="\/same\/1">Change/, 'and his answers still say what is so');
});

test('1. a listing row cannot put an ad he called another home beside the other one, wherever the two are; any other move is the run\'s to make', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c', 'd']);
  await answer(env, pair, 'different');
  for (const [key, to] of [['site-a:a', 'p_b'], ['site-e:b', 'p_a']]) {
    const said = await send(env, { run: run(4), listings: [ad(key!, to!)] });
    assert.deepEqual(said.held.map((h: any) => [h.key, h.pair, h.his]), [[key, pair, 'different']]);
    assert.match(said.held[0].reason, /two homes/);
  }
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-e:b')], ['p_a', 'p_b']);
  // His answer is about the two ads he was shown. p_c is joined into p_a by a rule: its ad is
  // not one of them, and where it goes is the run's to say.
  await send(env, { run: run(5), merges: [{ from: 'p_c', into: 'p_a', rule: 'address' }] });
  assert.deepEqual((await send(env, { run: run(6), listings: [ad('site-b:c', 'p_b')] })).held, []);
  assert.equal(where(raw, 'site-b:c'), 'p_b');
  // B's ad is carried into D by a rule: it still never goes to the home A's ad is in, and D's own ad may.
  await send(env, { run: run(7), merges: [{ from: 'p_b', into: 'p_d', rule: 'address' }] });
  assert.equal(where(raw, 'site-e:b'), 'p_d');
  assert.equal((await send(env, { run: run(8), listings: [ad('site-e:b', 'p_a')] })).held.length, 1);
  assert.equal(where(raw, 'site-e:b'), 'p_d');
  assert.deepEqual((await send(env, { run: run(9), listings: [ad('site-c:d', 'p_a')] })).held, []);
  // Nor does A's ad go to the home B's ad is in now.
  assert.equal((await send(env, { run: run(10), listings: [ad('site-a:a', 'p_d')] })).held.length, 1);
  assert.equal(where(raw, 'site-a:a'), 'p_a');
  // A move his answers say nothing about stays the run's.
  const { env: e2, raw: r2 } = testDb();
  await seed(e2, r2, ['a', 'b', 'c']);
  await send(e2, { run: run(4), listings: [ad('site-b:c', 'p_b')] });
  assert.equal(where(r2, 'site-b:c'), 'p_b');
});

test('1. his Same home holds for both ads he was shown, also when the rules had joined them before he answered', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  await answer(env, pair, 'same');                                             // recorded: they were one home already
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins WHERE who = 'him'`), 0);
  for (const key of ['site-e:b', 'site-a:a']) {
    const said = await send(env, { run: run(4), properties: [home('p_n', { lat: 51.0365 })], listings: [ad(key, 'p_n')] });
    assert.deepEqual(said.held.map((h: any) => [h.key, h.pair, h.his]), [[key, pair, 'same']]);
    assert.match(said.held[0].reason, /same home/i);
    assert.equal(where(raw, key), 'p_a');
  }
  // The same two ads, joined by him: the kept home's own ad is as much part of his answer as the other.
  const { env: e2, raw: r2 } = testDb();
  const p2 = await seed(e2, r2);
  await answer(e2, p2, 'same');
  assert.equal((await send(e2, { run: run(4), properties: [home('p_n', { lat: 51.0365 })], listings: [ad('site-a:a', 'p_n')] })).held.length, 1);
  assert.equal(where(r2, 'site-a:a'), 'p_a');
});

test('1. an ad his Not this home took out never comes back beside the ads it left, also after Not sure; elsewhere it is the run\'s to place', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200);
  const pair = pairId(raw, 'p_a', 'p_b');
  const said = await send(env, { run: run(4), listings: [ad('site-e:b', 'p_a')] });
  assert.deepEqual(said.held.map((h: any) => [h.key, h.pair, h.his]), [['site-e:b', pair, 'different']]);
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  // Into a third home, which holds none of the ads he took it away from, the rules may place it.
  assert.deepEqual((await send(env, { run: run(5), listings: [ad('site-e:b', 'p_c')] })).held, []);
  assert.equal(where(raw, 'site-e:b'), 'p_c');
  // Not sure about it afterwards hands nothing back to the rules: only he joins the two again.
  await answer(env, pair, 'later');
  const back = await send(env, { run: run(6), listings: [ad('site-e:b', 'p_a')] });
  assert.deepEqual(back.held.map((h: any) => [h.key, h.pair, h.his]), [['site-e:b', pair, 'later']]);
  assert.equal(where(raw, 'site-e:b'), 'p_c');
  // He joins two ads and takes that back: the ad may be placed anywhere but beside the other one.
  const { env: e2, raw: r2 } = testDb();
  const p2 = await seed(e2, r2, ['a', 'b', 'c']);
  await answer(e2, p2, 'same');
  await answer(e2, p2, 'undo', { undoes: lastClick(r2) });
  assert.equal(where(r2, 'site-e:b'), 'p_b');
  assert.equal(decided(r2, p2), null);
  await send(e2, { run: run(4), listings: [ad('site-e:b', 'p_c')] });
  assert.equal(where(r2, 'site-e:b'), 'p_c');
  const again = await send(e2, { run: run(5), listings: [ad('site-e:b', 'p_a')] });
  assert.deepEqual(again.held.map((h: any) => [h.key, h.his]), [['site-e:b', 'taken_back']]);
});

// ---------------------------------------------------------------- 2. a batch is judged as a whole

test('2. one batch of merges cannot join two homes he called two homes through a third', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await answer(env, pair, 'different');
  const said = await send(env, { run: run(4), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }, { from: 'p_b', into: 'p_c', rule: 'address' }] });
  // The first is the run's to make; the second would bring the two together, and is held.
  assert.deepEqual(said.held.map((h: any) => [h.kind, h.from, h.into, h.pair, h.his]), [['merge', 'p_b', 'p_c', pair, 'different']]);
  assert.match(said.held[0].reason, /two homes/);
  assert.deepEqual(all(raw, `SELECT id, merged_into FROM properties ORDER BY id`).map((r: any) => r.merged_into), ['p_c', null, null]);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 1);
  // Sent again on its own it is held as before.
  assert.equal((await send(env, { run: run(6), merges: [{ from: 'p_b', into: 'p_c', rule: 'address' }] })).held.length, 1);
  assert.equal(into(raw, 'p_b'), null);
  // And with what is merged already: a fourth home that would carry p_b into the group.
  const { env: e2, raw: r2 } = testDb();
  const p2 = await seed(e2, r2, ['a', 'b', 'c', 'd']);
  await answer(e2, p2, 'different');
  await send(e2, { run: run(4), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  const more = await send(e2, { run: run(5), merges: [{ from: 'p_c', into: 'p_d', rule: 'address' }, { from: 'p_b', into: 'p_d', rule: 'address' }] });
  assert.deepEqual(more.held.map((h: any) => [h.from, h.into]), [['p_b', 'p_d']]);
  assert.equal(into(r2, 'p_b'), null);
  assert.equal(where(r2, 'site-a:a'), 'p_d');
});

// ---------------------------------------------------------------- 3. a join moves no answers

test('3. Same home leaves each answer under the id he gave it on: the home he wants stays on Opportunities, lit as he left it', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await send(env, { run: run(3), inputs: [{ hash: '44136fa355b3678a1146ad16f7e8649e', json: '{}' }],
    verdicts: ['p_a', 'p_b'].map((id) => ({ property_id: id, hunt: OWNER_HUNT, stage: 'final', tier: 'opportunity', score: 80, why: 'near', tradeoffs: [], unknowns: [], red_flags: [], energy: null,
      input_hash: '44136fa355b3678a1146ad16f7e8649e', judge_version: 'jv1', models: 'test' })) });
  assert.equal((await click(env, '/p/p_a/react', { thumb: '1', home: 'p_a' })).status, 200);       // Worth a visit on A
  assert.equal((await click(env, '/p/p_b/react', { thumb: '-1', home: 'p_b' })).status, 200);      // later, Not for me on the duplicate ad
  await click(env, '/p/p_b/note', { body: 'the photos look staged', home: 'p_b' });
  await click(env, '/p/p_b/mark/light', { value: '-1', home: 'p_b' });
  const before = { reactions: all(raw, `SELECT id, property_id, thumb, undone_at FROM reactions ORDER BY id`), notes: all(raw, `SELECT id, property_id, body FROM notes ORDER BY id`),
    marks: all(raw, `SELECT property_id, category, value FROM marks ORDER BY property_id, category`), status: all(raw, STEPS_BY_HOME) };
  await answer(env, pair, 'same');
  assert.equal(into(raw, 'p_b'), 'p_a', 'A stays: he acted on both, and it was seen first');
  const after = { reactions: all(raw, `SELECT id, property_id, thumb, undone_at FROM reactions ORDER BY id`), notes: all(raw, `SELECT id, property_id, body FROM notes ORDER BY id`),
    marks: all(raw, `SELECT property_id, category, value FROM marks ORDER BY property_id, category`), status: all(raw, STEPS_BY_HOME) };
  assert.deepEqual(after, before, 'the join moved none of his answers, notes, marks or steps');
  const a = main(await page(env, '/p/p_a'));
  assert.match(a, /aria-pressed="true"[^>]*>Worth a visit</, 'its panel shows what he said under its own id');
  assert.doesNotMatch(a, /aria-pressed="true"[^>]*>Not for me</);
  assert.match(a, /On the Site E ad you answered: not for me/, 'what he did on the other ad is History');
  assert.match(a, /On the Site E ad you wrote: the photos look staged/);
  assert.match(a, /On the Site E ad: light −/);
  assert.match(main(await page(env, '/')), /href="\/\?p=p_a"/, 'and it is still on Opportunities');
  assert.equal(stepNow(raw, 'p_a'), 'watching');
  // Taken apart: there is nothing to move back, and nothing moved.
  await answer(env, pair, 'different');
  assert.deepEqual({ reactions: all(raw, `SELECT id, property_id, thumb, undone_at FROM reactions ORDER BY id`), notes: all(raw, `SELECT id, property_id, body FROM notes ORDER BY id`),
    marks: all(raw, `SELECT property_id, category, value FROM marks ORDER BY property_id, category`), status: all(raw, STEPS_BY_HOME) }, before);
  assert.doesNotMatch(main(await page(env, '/p/p_a')), /On the Site E ad/);
});

test('3. a step he took on the other ad is not the kept home\'s step', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' });
  await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' });              // Worth a visit on B: B is Watching
  await answer(env, pair, 'same');
  assert.equal(into(raw, 'p_b'), 'p_a');
  assert.equal(stepNow(raw, 'p_a'), null, 'A has no step of its own');
  assert.match(main(await page(env, '/p/p_a')), /On the Site E ad you answered: worth a visit/);
});

test('3. the site holds his rule for the run\'s merges: the home he acted on stays, and only he joins two he acted on', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c', 'd'], []);
  await click(env, '/p/p_b/note', { body: 'x', home: 'p_b' });
  let said = await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.deepEqual(said.held.map((h: any) => [h.kind, h.from, h.into, h.his]), [['merge', 'p_b', 'p_a', 'acted']]);
  assert.match(said.held[0].reason, /p_b/);
  assert.match(said.held[0].reason, /must be the one that stays/);
  assert.equal(into(raw, 'p_b'), null);
  await click(env, '/p/p_a/mark/light', { value: '1', home: 'p_a' });
  said = await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.match(said.held[0].reason, /Only you can say whether these are one home/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 0);
  // The other way round is the rule's to make, and sent again it is as it was.
  for (let i = 0; i < 2; i++) assert.deepEqual((await send(env, { run: run(4), merges: [{ from: 'p_c', into: 'p_a', rule: 'address' }] })).held, []);
  assert.equal(into(raw, 'p_c'), 'p_a');
  // What he did on a home joined into another counts for the home it is in now.
  assert.equal((await send(env, { run: run(5), merges: [{ from: 'p_a', into: 'p_d', rule: 'address' }] })).held.length, 1);
  assert.equal(into(raw, 'p_a'), null);
});

test('3. what he did on an ad counts for the home that ad is in now, also when the merge is older than this rule; a merge already made is left as it is', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], []);
  await click(env, '/p/p_b/note', { body: 'x', home: 'p_b' });               // he acted on B, and on nothing else
  // A merge made before the site held his rule: B is in A, his note still under B.
  raw.exec(`UPDATE properties SET merged_into = 'p_a' WHERE id = 'p_b'; UPDATE listings SET property_id = 'p_a' WHERE property_id = 'p_b'`);
  // Sent again by the run, it is left as it is: not refused, and not written down as a new join.
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.equal(into(raw, 'p_b'), 'p_a');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 0);
  // A, with the ad he wrote on inside it, is a home he acted on: it is not the one merged away.
  const said = await send(env, { run: run(4), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  assert.match(said.held[0].reason, /you answered on p_a but not on p_c, so p_a must be the one that stays/);
  assert.equal(into(raw, 'p_a'), null);
  await send(env, { run: run(5), merges: [{ from: 'p_c', into: 'p_a', rule: 'address' }] });   // the other way round is the rule's to make
  assert.equal(into(raw, 'p_c'), 'p_a');
});

// ---------------------------------------------------------------- 4. one home per address, through a join

const FLAT = { street: 'Voorbeeldsesteenweg', number: '611', box: '0101' };

test('4. the kept home takes the address of the home joined into it when it has none, and gives it back', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b'], [['a', 'b']], { b: FLAT });
  await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' });               // he acted on A: it stays
  const second = { run: run(9), properties: [home('p_x', { ...FLAT, lat: 51.0065 })] };
  await send(env, second, 400);                                                // before the join: one home per address
  await answer(env, pair, 'same');
  assert.equal(into(raw, 'p_b'), 'p_a');
  assert.deepEqual(one(raw, `SELECT street, number, box, address_key FROM properties WHERE id = 'p_a'`),
    { street: 'Voorbeeldsesteenweg', number: '611', box: '0101', address_key: '2801|voorbeeldsesteenweg|611|101' });
  const said = await send(env, second, 400);
  assert.match(said, /p_a/, 'the flat is not stored twice: the joined home holds its address');
  // Taken apart: each has its own address again, and the address is still held once.
  await answer(env, pair, 'different');
  assert.deepEqual(one(raw, `SELECT street, number, box, address_key, merged_into FROM properties WHERE id = 'p_a'`),
    { street: 'Voorbeeldsesteenweg', number: null, box: null, address_key: null, merged_into: null });
  assert.deepEqual(one(raw, `SELECT number, box, address_key, address_slot, merged_into FROM properties WHERE id = 'p_b'`),
    { number: '611', box: '0101', address_key: '2801|voorbeeldsesteenweg|611|101', address_slot: 0, merged_into: null });
  assert.match(await send(env, second, 400), /p_b/);
});

test('4. Same home and then Undo: the home that comes back is in its own slot, and its address is still held', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b'], [['a', 'b']], { b: { ...FLAT, address_id: 'be-vl:7000001' } });
  await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' });
  await answer(env, pair, 'same');
  assert.equal(one(raw, `SELECT address_id FROM properties WHERE id = 'p_a'`).address_id, 'be-vl:7000001');
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.deepEqual(one(raw, `SELECT address_slot, address_id, merged_into FROM properties WHERE id = 'p_b'`), { address_slot: 0, address_id: 'be-vl:7000001', merged_into: null });
  assert.equal(one(raw, `SELECT address_id FROM properties WHERE id = 'p_a'`).address_id, null);
  await send(env, { run: run(9), properties: [home('p_x', { ...FLAT, lat: 51.0065 })] }, 400);
  await send(env, { run: run(9), properties: [home('p_y', { street: 'Elders', number: '1', address_id: 'be-vl:7000001', lat: 51.0065 })] }, 400);
});

test('4. an address borrowed through two joins is held once all the way, and goes back with the home it belongs to', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['a', 'c']], { b: FLAT });
  const [ab, ac] = [pairId(raw, 'p_a', 'p_b'), pairId(raw, 'p_a', 'p_c')];
  const key = (id: string) => one(raw, `SELECT address_key FROM properties WHERE id = ?`, id).address_key;
  const second = { run: run(9), properties: [home('p_x', { ...FLAT, lat: 51.0065 })] };
  await answer(env, ab, 'same');                                               // B into A: A holds the flat's address
  await click(env, '/p/p_c/note', { body: 'x', home: 'p_c' });
  await answer(env, ac, 'same');                                               // A into C: C holds it
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), ['p_c', 'p_c']);
  assert.equal(key('p_c'), '2801|voorbeeldsesteenweg|611|101');
  assert.match(await send(env, second, 400), /p_c/);
  // The flat's own ad leaves: its address leaves with it, from every home on the way.
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-e:b', home: 'p_c' })).status, 200);
  assert.deepEqual(['p_a', 'p_b', 'p_c'].map(key), [null, '2801|voorbeeldsesteenweg|611|101', null]);
  assert.deepEqual(one(raw, `SELECT address_slot, merged_into FROM properties WHERE id = 'p_b'`), { address_slot: 0, merged_into: null });
  assert.match(await send(env, second, 400), /p_b/);
  // Undo: it is in C again, and C holds the address again.
  await answer(env, ab, 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_c' });
  assert.equal(into(raw, 'p_b'), 'p_c');
  assert.equal(key('p_c'), '2801|voorbeeldsesteenweg|611|101');
  assert.match(await send(env, second, 400), /p_c/);
  // The home in between leaves with the flat inside it: the address goes with them, and C has none.
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-a:a', home: 'p_c' })).status, 200);
  assert.deepEqual(['p_a', 'p_b', 'p_c'].map(key), ['2801|voorbeeldsesteenweg|611|101', '2801|voorbeeldsesteenweg|611|101', null]);
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), [null, 'p_a']);
  assert.match(await send(env, second, 400), /p_a/);
});

// ---------------------------------------------------------------- 6. Not this home takes out exactly that ad

/** Same on A,B (A stays), then Same on A,C with C staying: C holds the ads of all three. */
async function nested(env: Env, raw: any) {
  await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['a', 'c']]);
  const [ab, ac] = [pairId(raw, 'p_a', 'p_b'), pairId(raw, 'p_a', 'p_c')];
  await answer(env, ab, 'same');
  assert.equal(into(raw, 'p_b'), 'p_a');
  await click(env, '/p/p_c/note', { body: 'x', home: 'p_c' });               // he acted on C: it stays
  await answer(env, ac, 'same');
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), ['p_c', 'p_c']);
  return { ab, ac };
}

test('6. Not this home beside one ad takes out that ad only, and records his answer on the pair he decided', async () => {
  const { env, raw } = testDb();
  const { ab, ac } = await nested(env, raw);
  const c = main(await page(env, '/p/p_c'));
  // Each button names every ad that leaves with it.
  assert.match(c, /Not this home<span class="vh">: the Site E ad<\/span>/);
  assert.match(c, /Not this home<span class="vh">: the Site A and Site E ads<\/span>/);
  assert.match(c, /Leaves together with the Site E ad/);
  const clicks = n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`);
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-e:b', home: 'p_c' })).status, 200);
  assert.deepEqual(['site-a:a', 'site-e:b', 'site-b:c'].map((k) => where(raw, k)), ['p_c', 'p_b', 'p_c'], 'only the ad he pointed at left');
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), ['p_c', null]);
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, ac).decided, 'same', 'he never said A and C are two homes');
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, ab).decided, 'different');
  const acts = all(raw, `SELECT property_id, data FROM actions WHERE kind = 'same' ORDER BY id`).slice(clicks);
  assert.equal(acts.length, 1, 'one click, one answer');
  assert.deepEqual({ ...JSON.parse(acts[0].data), evidence: undefined }, { pair: ab, a: 'p_a', b: 'p_b', answer: 'separate', evidence: undefined, undoes: null, listing: 'site-e:b',
    ads: { a: ['site-a:a', 'site-b:c'], b: ['site-e:b'] }, facts: null }, 'the ads the list showed: those that stay, and the one that leaves');
  assert.equal(acts[0].property_id, 'p_c');
  const apart = one(raw, `SELECT kind, kept, absorbed, listings FROM joins ORDER BY id DESC LIMIT 1`);
  assert.deepEqual(apart, { kind: 'apart', kept: 'p_a', absorbed: 'p_b', listings: '["site-e:b"]' });
  // Undo beside it puts that ad back where it was, and nothing else moves.
  const after = main(await page(env, '/p/p_c'));
  assert.match(after, /Its own home again, just now/);
  await answer(env, ab, 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_c' });
  assert.deepEqual(['site-a:a', 'site-e:b', 'site-b:c'].map((k) => where(raw, k)), ['p_c', 'p_c', 'p_c']);
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), ['p_c', 'p_c']);
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, ab).decided, 'same');
});

test('6. the ad of the home in between leaves with what was joined into it, and that is the pair he decides', async () => {
  const { env, raw } = testDb();
  const { ab, ac } = await nested(env, raw);
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-a:a', home: 'p_c' })).status, 200);
  assert.deepEqual(['site-a:a', 'site-e:b', 'site-b:c'].map((k) => where(raw, k)), ['p_a', 'p_a', 'p_c']);
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), [null, 'p_a']);
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, ac).decided, 'different');
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, ab).decided, 'same', 'A and B are still one home, by his word');
  // And from there B can be taken out of A.
  assert.match(main(await page(env, '/p/p_a')), /Not this home<span class="vh">: the Site E ad<\/span>/);
});

// ---------------------------------------------------------------- 7. an answer after a side moved

/** Pair A,B open on his screen; meanwhile a rule merges A into C. */
async function movedUnderHim(env: Env, raw: any) {
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  return pair;
}

test('7. Two homes after a rule moved one side is recorded, and holds for the two ads wherever they are now', async () => {
  const { env, raw } = testDb();
  const pair = await movedUnderHim(env, raw);
  const res = await answer(env, pair, 'different');
  assert.equal(res.status, 200);
  const part = await res.text();
  assert.match(part, /<b>Kept as two homes\.<\/b>/);
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided, 'different');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 1);
  for (const m of [{ from: 'p_b', into: 'p_c' }, { from: 'p_c', into: 'p_b' }]) {
    const said = await send(env, { run: run(4), merges: [{ ...m, rule: 'address' }] });
    assert.deepEqual(said.held.map((h: any) => [h.kind, h.pair, h.his]), [['merge', pair, 'different']]);
    assert.match(said.held[0].reason, /two homes/);
  }
  assert.deepEqual([into(raw, 'p_b'), into(raw, 'p_c')], [null, null]);
  // The run reads the pair on the homes the ads are in now.
  const state = await (await get(env, '/api/state?kind=candidates')).json() as any;
  assert.deepEqual(state.rows.map((r: any) => [r.id, r.a, r.b, r.decided, r.apart]), [[pair, 'p_b', 'p_c', 'different', true]]);
  // Each of the two homes says it, about the other ad.
  assert.match(main(await page(env, '/p/p_c')), /Not the same home as Voorbeeldsesteenweg/);
  assert.match(main(await page(env, '/p/p_b')), /Not the same home as Voorbeeldsesteenweg/);
});

test('7. Same home or Not sure after a rule moved one side works on the two ads where they are now', async () => {
  // Same home joins the home A's ad was carried into with the home B's ad is in.
  const { env, raw } = testDb();
  const pair = await movedUnderHim(env, raw);
  const res = await answer(env, pair, 'same');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<b>Joined\.<\/b> One home now, with both ads/);
  assert.equal(where(raw, 'site-a:a'), where(raw, 'site-e:b'));
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided, 'same');
  assert.deepEqual(all(raw, `SELECT who, kept, absorbed FROM joins WHERE who = 'him'`), [{ who: 'him', kept: 'p_b', absorbed: 'p_c' }], 'the two homes the ads are in, the one seen first staying');
  // Not sure sets the pair aside, and from then on only he joins the two.
  const { env: e2, raw: r2 } = testDb();
  const p2 = await movedUnderHim(e2, r2);
  assert.match(await (await answer(e2, p2, 'later')).text(), /Asked again if either ad changes/);
  assert.equal(n(r2, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 1);
  assert.equal((await send(e2, { run: run(4), merges: [{ from: 'p_b', into: 'p_c', rule: 'address' }] })).held.length, 1);
  assert.equal(into(r2, 'p_b'), null);
  // Without script, from every place he can answer from, he lands where he was.
  const { env: e3, raw: r3 } = testDb();
  const p3 = await movedUnderHim(e3, r3);
  for (const [from, extra, back] of [['same', {}, `/same/${p3}#pair-${p3}`], ['answers', {}, '/same/answers'], ['home', { home: 'p_b' }, '/p/p_b#ads-p_b']] as Array<[string, Record<string, string>, string]>) {
    const plain = await answer(e3, p3, 'later', { from, ...extra }, false);
    assert.equal(plain.status, 303);
    assert.equal(plain.headers.get('location'), back, `from ${from}`);
  }
  assert.equal(n(r3, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 1, 'the same answer again is not a second click');
});

test('7. a pair whose families already hold his answer is not asked again, under whatever ids the run sends it', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await answer(env, pair, 'different');
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  await send(env, { run: run(4), candidates: [{ a: 'p_b', b: 'p_c', reason: 'same place' }] });
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM match_candidates`), 1, 'the question he answered is not stored a second time');
  assert.doesNotMatch(main(await page(env, '/')), /class="task same"/);
  assert.doesNotMatch(main(await page(env, '/p/p_b')), /Same home as this ad/);
  // A pair stored before the side moved is not asked either, and Same on it cannot contradict him.
  const { env: e2, raw: r2 } = testDb();
  const ab = await seed(e2, r2, ['a', 'b', 'c'], [['a', 'b'], ['b', 'c']]);
  const bc = pairId(r2, 'p_b', 'p_c');
  await answer(e2, ab, 'different');
  await send(e2, { run: run(3), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  assert.doesNotMatch(main(await page(e2, '/')), /class="task same"/, 'not asked again');
  assert.doesNotMatch(await page(e2, '/settings'), /pair of ads to check/);
  const res = await answer(e2, bc, 'same');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<b>Not joined\.<\/b> You answered that two of these ads are two homes/);
  assert.equal(into(r2, 'p_b'), null, 'A and B are not put in one home against his answer');
  assert.equal(one(r2, `SELECT decided FROM match_candidates WHERE id = ?`, bc).decided, null);
  assert.equal(one(r2, `SELECT decided FROM match_candidates WHERE id = ?`, ab).decided, 'different');
});

// ---------------------------------------------------------------- 8. what a page compares is stored, not worked out

test('8. what a pair he was not sure of shows is stored again when his own answer changes it: an address a join brings, and takes away again', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['a', 'c']], { b: FLAT });
  const [ab, ac] = [pairId(raw, 'p_a', 'p_b'), pairId(raw, 'p_a', 'p_c')];
  await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' });               // he acted on A: it stays
  await answer(env, ac, 'later');
  const asked = async () => /Same home as this ad\?/.test(main(await page(env, '/p/p_c')));
  assert.equal(await asked(), false, 'set aside');
  await answer(env, ab, 'same');                                               // A takes the flat's address: the pair of A and C shows it
  assert.equal(one(raw, `SELECT number FROM properties WHERE id = 'p_a'`).number, '611');
  assert.equal(await asked(), true, 'asked again: the address shown for one of the two changed');
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });  // and gives it back
  assert.equal(one(raw, `SELECT number FROM properties WHERE id = 'p_a'`).number, null);
  assert.equal(await asked(), false, 'as he saw it when he was not sure');
});

// ---------------------------------------------------------------- 9. asked again if either ad changes

test('9. Not sure comes back for a changed fact the page shows, and for nothing else', async () => {
  const sure = async (change: (env: Env) => Promise<unknown>) => {
    const { env, raw } = testDb();
    await send(env, { run: run(1), properties: [home('p_a'), home('p_b', { lat: 50.99669, living_m2: 95 })],
      listings: [ad('site-a:a', 'p_a', { photos: PICS('a'), description: 'bright' }), ad('site-e:b', 'p_b', { photos: PICS('b') })] });
    await send(env, { run: run(2), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence: { floor: { p_a: 1, p_b: 1, from: 'text' } } }] });
    const pair = pairId(raw, 'p_a', 'p_b');
    await answer(env, pair, 'later');
    const kept = one(raw, `SELECT later_facts, facts FROM match_candidates WHERE id = ?`, pair);
    assert.ok(kept.later_facts && kept.facts === kept.later_facts, 'what he was shown is stored when he answers');
    assert.doesNotMatch(main(await page(env, '/')), /class="task same"/);
    await change(env);
    return /class="task same"/.test(main(await page(env, '/')));
  };
  const listing = (data: object, over: object = {}) => ({ run: run(3), listings: [ad('site-a:a', 'p_a', { photos: PICS('a'), description: 'bright', ...data }, over)] });
  assert.equal(await sure((env) => send(env, listing({ photos: [...PICS('a')].reverse() }))), false, 'the same photos in another order');
  assert.equal(await sure((env) => send(env, listing({ photos: PICS('a').map((u) => `${u}?token=abc123`) }))), false, 'the same photos with a token on each address');
  assert.equal(await sure((env) => send(env, { run: run(3), properties: [home('p_a', { lat: 50.9966001 })] })), false, 'a pin moved by a centimetre');
  assert.equal(await sure((env) => send(env, listing({ description: 'rewritten from top to bottom' }))), false, 'a rewritten description');
  assert.equal(await sure((env) => send(env, { run: run(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence: { floor: { p_a: 2, p_b: 1, from: 'text' } } }] })), true, 'a changed floor');
  assert.equal(await sure((env) => send(env, listing({ photos: [...PICS('a'), 'https://img.test/a/new.jpg'] }))), true, 'a new photo');
  assert.equal(await sure((env) => send(env, { run: run(3), properties: [home('p_a', { price: 441000 })] })), true, 'a price');
  // An ad taken off its portal, while its home has another ad for sale. Its home gone with it, the
  // pair is not worth asking: it waits only while both homes are for sale.
  const gone = { key: 'site-a:a', property_id: 'p_a', missed_runs: 3, gone: 'missing' };
  assert.equal(await sure((env) => send(env, { run: run(3), listings: [ad('site-b:a2', 'p_a')], missed: [gone] })), true, 'an ad taken off its portal');
  assert.equal(await sure((env) => send(env, { run: run(3), missed: [gone] })), false, 'an ad taken off its portal, and its home with it');
  assert.equal(await sure((env) => send(env, { run: run(3), properties: [home('p_a', { lat: 50.9976 })] })), true, 'a pin moved down the street');
});

test('9. the run refreshes what it counted while he has not decided, Not sure included; never after', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  const evidence = () => JSON.parse(one(raw, `SELECT evidence FROM match_candidates WHERE id = ?`, pair).evidence ?? 'null');
  const count = (m: number) => ({ candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence: { distance_m: m } }] });
  await send(env, { run: run(3), ...count(3) });
  assert.deepEqual(evidence(), { distance_m: 3 });
  await answer(env, pair, 'later');
  await send(env, { run: run(4), ...count(4) });
  assert.deepEqual(evidence(), { distance_m: 4 }, 'not sure is not a decision');
  await answer(env, pair, 'different');
  await send(env, { run: run(5), ...count(5) });
  assert.deepEqual(evidence(), { distance_m: 4 }, 'decided: as he saw it');
});

// ---------------------------------------------------------------- 11. a stale page and a join of the rules

/** Pair A,B open on his screen; meanwhile a rule joins the two. */
async function joinedUnderHim(env: Env, raw: any) {
  const pair = await seed(env, raw);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  return pair;
}

test('11. Not sure on a pair the rules have joined since changes nothing, and says so', async () => {
  const { env, raw } = testDb();
  const pair = await joinedUnderHim(env, raw);
  const res = await answer(env, pair, 'later');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<b>Nothing changed\.<\/b> These two ads are one home now/);
  assert.equal(into(raw, 'p_b'), 'p_a', 'the join of the rules stands');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 1);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 0);
  assert.match((await answer(env, pair, 'later', {}, false)).headers.get('location') ?? '', new RegExp(`^/same/${pair}\\?said=joined&t=[0-9]{13}#pair-${pair}$`));
  const html = main(await page(env, `/same/${pair}`));
  assert.match(html, /value="different"/);
  assert.doesNotMatch(html, /value="later"/, 'Not sure is not offered on two ads that are one home: it would take nothing apart');
});

test('11. Same home on a pair the rules have joined, then Undo: only his click is taken back', async () => {
  const { env, raw } = testDb();
  const pair = await joinedUnderHim(env, raw);
  await answer(env, pair, 'same');
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided, 'same');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 1, 'his Same joined nothing: they were one home');
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.equal(into(raw, 'p_b'), 'p_a', 'Undo did not take the join of the rules apart');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 1);
  assert.deepEqual(one(raw, `SELECT decided, later_at FROM match_candidates WHERE id = ?`, pair), { decided: null, later_at: null });
  assert.deepEqual(all(raw, `SELECT data FROM actions WHERE kind = 'same' ORDER BY id`).map((r: any) => JSON.parse(r.data).answer), ['same', 'undo']);
  // Only his explicit Two homes takes it apart; and Undo of that puts it back.
  await answer(env, pair, 'different');
  assert.equal(into(raw, 'p_b'), null);
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.equal(into(raw, 'p_b'), 'p_a');
});

test('11. Undo of an answer that only said something never leaves "same home" on two ads that are two homes', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }, { from: 'p_b', into: 'p_c', rule: 'address' }] });
  await answer(env, pair, 'same');                                             // one home already, through C: recorded
  assert.equal(decided(raw, pair), 'same');
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-a:a', home: 'p_c' })).status, 200);   // A is its own home again
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), [null, 'p_c']);
  await answer(env, pair, 'different');                                        // recorded, between A and the home B is in
  assert.equal(decided(raw, pair), 'different');
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.equal(decided(raw, pair), null, 'before that click it said same home; they are two homes, so it says nothing');
  assert.deepEqual(['p_a', 'p_b'].map((id) => into(raw, id)), [null, 'p_c'], 'and Undo moved nothing');
});

// ---------------------------------------------------------------- 12. the smaller ones

test('12. a join is never replaced under its own id either', async () => {
  const { env, raw } = testDb();
  await joinedUnderHim(env, raw);
  const before = JSON.stringify(all(raw, `SELECT * FROM joins`));
  for (const how of ['INSERT OR REPLACE', 'REPLACE', 'INSERT OR IGNORE', 'INSERT']) {
    assert.throws(() => raw.exec(`${how} INTO joins (id, at, kind, kept, absorbed, who, listings) VALUES (1, 1, 'join', 'p_x', 'p_y', 'him', '[]')`), /never replaced/, how);
  }
  assert.equal(JSON.stringify(all(raw, `SELECT * FROM joins`)), before);
});

test('12. a join deletes no event: the same event on both homes is shown once, and both have theirs when the join is taken apart', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  const at = T0 + 30 * 60_000;
  await send(env, { run: run(3), events: ['p_a', 'p_b'].map((id) => ({ property_id: id, at, kind: 'status', old: 'for_sale', new: 'under_option' })) });
  const events = () => all(raw, `SELECT property_id, kind, at FROM events ORDER BY property_id, id`);
  const before = events();
  assert.equal(before.length, 2);
  await answer(env, pair, 'same');
  assert.equal(events().length, 2, 'none deleted');
  assert.equal([...main(await page(env, '/p/p_a')).matchAll(/Now under option, was for sale/g)].length, 1, 'shown once');
  await answer(env, pair, 'different');
  assert.deepEqual(events(), before);
});

test('12. a second Not this home from a stale list is answered with what is so, not with an error', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await answer(env, pair, 'same');
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200);
  const clicks = n(raw, `SELECT COUNT(*) AS n FROM actions`);
  const stale = { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' };       // the list as it was before the first tap
  const again = await click(env, '/p/p_a/separate', stale);
  assert.equal(again.status, 200);
  const part = await again.text();
  // His own tap took it out a moment ago: the list says so, with its Undo, and that is all there is to say.
  assert.match(part, /Its own home again, just now/);
  assert.doesNotMatch(part, /Nothing changed/);
  assert.match(part, /id="ads-p_a"/, 'with the ads as they are');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM actions`), clicks, 'nothing stored');
  const plain = await click(env, '/p/p_a/separate', stale, false);
  assert.match(plain.headers.get('location') ?? '', /^\/p\/p_a\?said=out&t=[0-9]{13}&ad=site-e%3Ab#ads-p_a$/);
  // Once that moment has passed, the same tap is told that the ad is not part of this home.
  raw.exec(`DROP TRIGGER joins_never_changed; UPDATE joins SET at = at - 3600000 WHERE kind = 'apart'`);
  assert.match(await (await click(env, '/p/p_a/separate', stale)).text(), /<b>Nothing changed\.<\/b> That ad is not part of this home/);
  // The home's own first ad was never his to take out: no page offers it.
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-a:a', home: 'p_a' })).status, 400);
});

test('12. a line named in the address is one of the fixed lines, for a tap of a moment ago, and one that can be checked only while it is true', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  const t = Date.now();
  // Not a code, or not of a moment ago: nothing is said.
  for (const said of ['held_join', 'held_apart', 'indirect', 'joined', 'answered_two', 'changed', 'nonsense', 'moved_same']) {
    for (const when of ['', `&t=${t - 600_000}`, '&t=soon']) {
      const html = main(await page(env, `/same/${pair}?said=${said}${when}`));
      assert.doesNotMatch(html, /Not done|Not joined|Not taken apart|Not set aside|Nothing changed/, `${said}${when} on an open pair`);
    }
  }
  assert.doesNotMatch(main(await page(env, `/same/${pair}?said=nonsense&t=${t}`)), /Not joined|Nothing changed/);
  // One that can be checked is said only while it is true.
  assert.doesNotMatch(main(await page(env, `/same/${pair}?said=joined&t=${t}`)), /Nothing changed/, 'they are two homes');
  assert.doesNotMatch(main(await page(env, `/p/p_a?said=out&t=${t}&ad=site-a%3Aa`)), /Nothing changed/, 'the ad is part of this home');
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.match(main(await page(env, `/same/${pair}?said=joined&t=${t}`)), /Nothing changed/);
  // One that cannot (it was true of the moment of the tap) is said for that moment.
  assert.match(main(await page(env, `/same/${pair}?said=held_join&t=${t}`)), /Not joined\.<\/b> Another home holds this address/);
  assert.match(main(await page(env, `/p/p_a?said=held_apart&t=${t}`)), /Not taken apart\.<\/b> Another home holds the address/);
});

test('12. a home\'s page counts "just now" from the time of the request, not from the clock of the code that draws it', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await answer(env, pair, 'same');
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  const at = Number(one(raw, `SELECT at FROM joins WHERE kind = 'apart'`).at);
  const view = (await propertyView(env, OWNER_HUNT, 'p_a'))!;
  assert.equal((await extrasFor(env, await whoOf(env), OWNER_HUNT, view, at + 60_000)).same!.out.length, 1, 'a minute later: Undo is offered');
  assert.equal((await extrasFor(env, await whoOf(env), OWNER_HUNT, view, at + 31 * 60_000)).same!.out.length, 0, 'half an hour later: not any more');
});

test('12. a tap that loses to another between its read and its write stores nothing of its own, and what the other did stands', async () => {
  // Not this home from two tabs: the second to be written finds the ad gone, and says so.
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  meanwhile(env, () => click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' }));
  const twice = await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  assert.equal(twice.status, 200);
  assert.match(await twice.text(), /Its own home again, just now/, 'the list as it is: the ad out, with its Undo');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 1, 'one answer, not two');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins WHERE kind = 'apart'`), 1);
  // Undo of his Same home, overtaken by Not this home in another tab: the later answer stands.
  const { env: e2, raw: r2 } = testDb();
  const p2 = await seed(e2, r2);
  await answer(e2, p2, 'same');
  const mine = lastClick(r2);
  meanwhile(e2, () => click(e2, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' }));
  assert.equal((await answer(e2, p2, 'undo', { undoes: mine })).status, 200);
  assert.equal(decided(r2, p2), 'different', 'two homes, by the answer he gave last');
  assert.deepEqual(all(r2, `SELECT data FROM actions WHERE kind = 'same' ORDER BY id`).map((r: any) => JSON.parse(r.data).answer), ['same', 'separate'], 'the Undo that came too late is not kept');
  // Same home, while the run joins one of the two to a third home: nothing is written on what he
  // saw before; read again, his answer joins the homes the two ads are in by then.
  const { env: e3, raw: r3 } = testDb();
  const p3 = await seed(e3, r3, ['a', 'b', 'c']);
  meanwhile(e3, () => send(e3, { run: run(3), merges: [{ from: 'p_b', into: 'p_c', rule: 'address' }] }));
  const same = await answer(e3, p3, 'same');
  assert.equal(same.status, 200);
  assert.match(await same.text(), /<b>Joined\.<\/b> One home now, with both ads/);
  assert.deepEqual(all(r3, `SELECT id, merged_into FROM properties ORDER BY id`).map((r: any) => r.merged_into), [null, 'p_a', 'p_a'], 'no chain: the home the run joined B into went into A, and B with it');
  assert.equal(where(r3, 'site-a:a'), where(r3, 'site-e:b'), 'and the two ads he answered about are one home');
  assert.deepEqual(all(r3, `SELECT kept, absorbed FROM joins WHERE who = 'him'`), [{ kept: 'p_a', absorbed: 'p_c' }], 'one join of his, of the homes as they were at the write');
  assert.equal(n(r3, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 1);
});

test('12. a pair set aside whose stored fingerprint is missing is asked again, not hidden for good', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await answer(env, pair, 'later');
  assert.doesNotMatch(main(await page(env, '/')), /class="task same"/);
  raw.prepare(`UPDATE match_candidates SET facts = NULL WHERE id = ?`).run(pair);
  assert.match(main(await page(env, '/')), /class="task same"/);
});
