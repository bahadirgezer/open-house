// Same home? The pairs the rules could not settle, his answer to each, and what it does: on
// real SQL, through the Worker, as the run and his phone send it. The run's side stays a
// suggestion; his click is stored once, in order, and a join is written down so that it can
// be taken apart exactly, leaving everything he did where it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, ntfyInbox, post, session, STEPS_BY_HOME, T0, testDb } from './lib/testdb.ts';

ntfyInbox();
const HOUR = 3_600_000;
type Env = Parameters<typeof post>[0];
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const pics = (who: string, files: string[]) => files.map((f) => `https://img.test/${who}/${f}.jpg`);
const SHARED = ['s1', 's2', 's3'];
// Two flats of one new build, as two ads without number or box.
const HOME_A = { id: 'p_a', postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat: 50.9966, lon: 4.4487,
  type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale' };
const HOME_B = { ...HOME_A, id: 'p_b', lat: 50.99669, living_m2: 95, price: 453000 };
const listing = (key: string, property_id: string, data: object = {}, price = 463000) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: `h-${key}`, row_hash: 'r',
    price, status: 'for_sale', missed_runs: 0, gone: false };
};
const AD_A = (over: object = {}) => listing('site-a:611', 'p_a', { price: 463000, agency: 'MODÉLA', parking_indoor: 1,
  photos: [...pics('a', ['a1', 'a2']), ...SHARED.map((s) => `https://img.test/a/${s}.jpg`)], ...over });
const AD_B = (over: object = {}) => listing('site-a:613', 'p_b', { price: 453000, agency: 'MODÉLA', parking_indoor: 1,
  photos: [...pics('b', ['b1']), ...SHARED.map((s) => `https://img.test/b/${s}.jpg`)], ...over }, 453000);
const EVIDENCE = { distance_m: 10, floor: { p_a: 1, p_b: 1, from: 'text' },
  same_files: SHARED.map((s) => [`https://img.test/a/${s}.jpg`, `https://img.test/b/${s}.jpg`]) };

const send = async (env: Env, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  assert.equal(res.status, expect, text);
  return res.status === 200 ? JSON.parse(text) : text;
};
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...args) as any) });
const all = (raw: any, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...args).map((r: any) => ({ ...r }));
const n = (raw: any, sql: string, ...args: unknown[]) => Number(one(raw, sql, ...args).n);

/** Two homes, one ad each, and the pair the rules were unsure of. Answers the pair's id. */
async function seedPair(env: Env, raw: any, evidence: unknown = EVIDENCE): Promise<number> {
  await send(env, { run: run(1), properties: [HOME_A, HOME_B], listings: [AD_A(), AD_B()] });
  await send(env, { run: run(2), candidates: [{ a: 'p_b', b: 'p_a', reason: 'same building, no box', evidence }] });
  return Number(one(raw, `SELECT id FROM match_candidates WHERE a = 'p_a' AND b = 'p_b'`).id);
}

let taps = 0;
const tap = () => `tap-${String(++taps).padStart(8, '0')}`;
/** A tap of his, as his phone sends it: with script (x-live) unless `live` is false. */
async function click(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const answer = (env: Env, pair: number, value: string, extra: Record<string, string> = {}, live = true) =>
  click(env, `/same/${pair}`, { answer: value, tap: tap(), ...extra }, live);
const page = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();

/** Everything he did, counted where it is now: per home, his reactions, notes, marks and status. */
const where = (raw: any) => ({
  actions: all(raw, `SELECT id, kind, property_id, data FROM actions ORDER BY id`),
  reactions: all(raw, `SELECT id, property_id, thumb, undone_at FROM reactions ORDER BY id`),
  notes: all(raw, `SELECT id, property_id, body FROM notes ORDER BY id`),
  marks: all(raw, `SELECT property_id, category, value FROM marks ORDER BY property_id, category`),
  status: all(raw, STEPS_BY_HOME),
});

/** He does something on both homes first: an answer, a note and a mark each, and a status on one. */
async function hisClicks(env: Env) {
  for (const [id, thumb] of [['p_a', '1'], ['p_b', '-1']]) {
    assert.equal((await click(env, `/p/${id}/react`, { thumb: thumb!, tap: tap() })).status, 200);
    assert.equal((await click(env, `/p/${id}/note`, { body: `note on ${id}`, tap: tap() })).status, 200);
  }
  await click(env, '/p/p_a/mark/light', { value: '1', tap: tap() });
  await click(env, '/p/p_b/mark/light', { value: '-1', tap: tap() });
  await click(env, '/p/p_b/mark/price', { value: '1', tap: tap() });
}

// ---------------------------------------------------------------- the run's side: a suggestion

test('a pair may carry what the run counted, stored as sent and read back with his answer', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  const row = one(raw, `SELECT a, b, reason, evidence, decided FROM match_candidates WHERE id = ?`, pair);
  assert.deepEqual(JSON.parse(row.evidence), EVIDENCE);
  assert.equal(row.decided, null);
  const state = await (await get(env, '/api/state?kind=candidates')).json() as any;
  assert.deepEqual(state.rows, [{ id: pair, a: 'p_a', b: 'p_b', reason: 'same building, no box', decided: null, decided_at: null, apart: false, evidence: EVIDENCE,
    settled: null, his: false, moved: false }]);
  assert.deepEqual(one(raw, `SELECT ads_a, ads_b FROM match_candidates WHERE id = ?`, pair), { ads_a: '["site-a:611"]', ads_b: '["site-a:613"]' }, 'and it is about the ads the two homes hold');
});

test('evidence is an object of at most 4,000 characters; a pair carries nothing else, and never a decision', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [HOME_A, HOME_B] });
  const cand = (over: object) => ({ run: run(2), candidates: [{ a: 'p_a', b: 'p_b', ...over }] });
  assert.match(await send(env, cand({ evidence: 'same' }), 400), /evidence/);
  assert.match(await send(env, cand({ evidence: [1, 2] }), 400), /evidence/);
  assert.match(await send(env, cand({ evidence: { note: 'x'.repeat(4000) } }), 400), /4,?000/);
  assert.match(await send(env, cand({ decided: 'same' }), 400), /decided/);
  assert.match(await send(env, cand({ decided_at: 1 }), 400), /decided_at/);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM match_candidates`), 0, 'nothing of a refused batch is stored');
  await send(env, cand({ evidence: { note: 'x'.repeat(3980) } }));
});

test('the run cannot decide, re-open or refresh a pair he answered; it refreshes the counts of an open one', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await send(env, { run: run(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'again', evidence: { distance_m: 12 } }] });
  assert.deepEqual(JSON.parse(one(raw, `SELECT evidence FROM match_candidates WHERE id = ?`, pair).evidence), { distance_m: 12 }, 'open: refreshed');
  assert.equal((await answer(env, pair, 'different')).status, 200);
  await send(env, { run: run(4), candidates: [{ a: 'p_a', b: 'p_b', reason: 'once more', evidence: { distance_m: 99 } }] });
  const row = one(raw, `SELECT decided, evidence, reason FROM match_candidates WHERE id = ?`, pair);
  assert.equal(row.decided, 'different', 'his answer stands');
  assert.deepEqual(JSON.parse(row.evidence), { distance_m: 12 }, 'answered: left as he saw it');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM match_candidates`), 1);
});

test('a merge the run sends for a pair he called two homes is not made, and the answer names his', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await answer(env, pair, 'different');
  const said = await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'certificate' }] });
  assert.deepEqual(said.held, [{ kind: 'merge', from: 'p_b', into: 'p_a', pair, his: 'different', reason: `you said these are two homes (pair ${pair}). Only you can join them` }]);
  assert.equal(one(raw, `SELECT merged_into FROM properties WHERE id = 'p_b'`).merged_into, null);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 0);
});

test('every merge of the run is written down once, with its rule and the listings that moved', async () => {
  const { env, raw } = testDb();
  await seedPair(env, raw);
  const merge = { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] };
  await send(env, merge);
  await send(env, merge);                                     // sent again: as it was
  const rows = all(raw, `SELECT kind, kept, absorbed, who, rule, run_id, action_id, listings FROM joins`);
  assert.deepEqual(rows, [{ kind: 'join', kept: 'p_a', absorbed: 'p_b', who: 'rule', rule: 'address', run_id: 'r_3', action_id: null,
    listings: '["site-a:613"]' }]);
  assert.match(await send(env, { run: run(4), merges: [{ from: 'p_x', into: 'p_a', rule: 'x'.repeat(61) }] }, 400), /rule/);
  assert.match(await send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', why: 'no' }] }, 400), /why/);
});

test('joins are never changed and never deleted', async () => {
  const { env, raw } = testDb();
  await seedPair(env, raw);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.throws(() => raw.exec(`UPDATE joins SET who = 'him'`), /never changed/);
  assert.throws(() => raw.exec(`DELETE FROM joins`), /never deleted/);
});

// ---------------------------------------------------------------- his answer

test('Same home: one click, stored once, and the two homes are one at once, in the same write', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await click(env, '/p/p_b/react', { thumb: '1', tap: tap() });        // he acted on p_b only: it stays
  const before = where(raw);
  const t = tap();
  for (let i = 0; i < 2; i++) assert.equal((await click(env, `/same/${pair}`, { answer: 'same', tap: t })).status, 200, 'the retry is answered as saved');
  const acts = all(raw, `SELECT kind, property_id, data, screen, asked FROM actions WHERE kind = 'same'`);
  assert.equal(acts.length, 1, 'the same tap twice is one click');
  assert.deepEqual(JSON.parse(acts[0].data), { pair, a: 'p_a', b: 'p_b', answer: 'same', evidence: EVIDENCE, undoes: null, listing: null,
    ads: { a: ['site-a:611'], b: ['site-a:613'] }, facts: null });
  assert.equal(acts[0].screen, 'same');
  assert.equal(acts[0].property_id, null, 'the pair is on screen, not one home');
  const joins = all(raw, `SELECT kind, kept, absorbed, who, rule, action_id, listings FROM joins`);
  assert.equal(joins.length, 1, 'one join');
  assert.deepEqual({ ...joins[0], action_id: undefined }, { kind: 'join', kept: 'p_b', absorbed: 'p_a', who: 'him', rule: null, action_id: undefined,
    listings: '["site-a:611"]' });
  assert.equal(joins[0].action_id, Number(one(raw, `SELECT id FROM actions WHERE kind = 'same'`).id), 'the join names his click');
  assert.equal(one(raw, `SELECT merged_into FROM properties WHERE id = 'p_a'`).merged_into, 'p_b');
  assert.deepEqual(all(raw, `SELECT key, property_id FROM listings ORDER BY key`).map((l: any) => l.property_id), ['p_b', 'p_b']);
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided, 'same');
  const after = where(raw);
  assert.deepEqual(after.actions.slice(0, before.actions.length), before.actions, 'his earlier clicks keep the id they were made under');
});

test('the home he acted on stays; acted on both or neither, the one seen first', async () => {
  for (const [acted, kept] of [[['p_a'], 'p_a'], [[], 'p_a'], [['p_a', 'p_b'], 'p_a']] as Array<[string[], string]>) {
    const { env, raw } = testDb();
    const pair = await seedPair(env, raw);
    for (const id of acted) await click(env, `/p/${id}/note`, { body: 'x', tap: tap() });
    await answer(env, pair, 'same');
    assert.equal(one(raw, `SELECT kept FROM joins`).kept, kept, `acted on ${acted.join(', ') || 'neither'}`);
  }
});

test('Two homes keeps them apart; Not sure leaves them as they are, out of the way until an ad changes', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  assert.match(await page(env, '/'), /class="task same"/, 'a pair waits: one quiet row');
  await answer(env, pair, 'later');
  let row = one(raw, `SELECT decided, later_at, later_facts FROM match_candidates WHERE id = ?`, pair);
  assert.equal(row.decided, null, 'not sure is not a decision');
  assert.ok(row.later_at && row.later_facts);
  assert.doesNotMatch(await page(env, '/'), /class="task same"/, 'not asked while nothing changed');
  // A run that changes nothing he was shown: still not asked.
  await send(env, { run: run(3), listings: [AD_A({ description: 'new words' })] });
  assert.doesNotMatch(await page(env, '/'), /class="task same"/);
  // A price on either ad: asked again.
  await send(env, { run: run(4), properties: [{ ...HOME_B, price: 441000 }], listings: [AD_B({ price: 441000 })] });
  assert.match(await page(env, '/'), /class="task same"/, 'an ad changed a fact on the page: the pair is back');
  await answer(env, pair, 'different');
  row = one(raw, `SELECT decided, later_at FROM match_candidates WHERE id = ?`, pair);
  assert.deepEqual(row, { decided: 'different', later_at: null });
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`), 0);
  assert.doesNotMatch(await page(env, '/'), /class="task same"/);
  assert.deepEqual(all(raw, `SELECT data FROM actions WHERE kind = 'same'`).map((r: any) => JSON.parse(r.data).answer), ['later', 'different']);
});

test('a join and its undoing leave every click, reaction, note and mark where it was', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await hisClicks(env);
  const before = where(raw);
  await answer(env, pair, 'same');
  const kept = one(raw, `SELECT kept, absorbed FROM joins`);
  assert.deepEqual(kept, { kept: 'p_a', absorbed: 'p_b' });
  // Joined: nothing he did has moved, and the one home's page shows it all.
  assert.deepEqual(where(raw), { ...before, actions: where(raw).actions, status: where(raw).status });
  assert.deepEqual(where(raw).status.map((r: any) => r.user_status), before.status.map((r: any) => r.user_status));
  const joined = await page(env, '/p/p_a');
  assert.match(joined, /note on p_a/);
  assert.match(joined, /note on p_b/);
  assert.match(joined, /Also in another Site A ad\. <a href="#ads-p_a">The ads<\/a>/);
  assert.equal((await browse(env, '/p/p_b', { redirect: 'manual', headers: { cookie: await session(env) } })).headers.get('location'), '/p/p_a',
    'the old address goes to the home it became');
  // Taken apart, from the pair's own page.
  const firstJoin = one(raw, `SELECT * FROM joins`);
  await answer(env, pair, 'different');
  const after = where(raw);
  assert.deepEqual(after.reactions, before.reactions);
  assert.deepEqual(after.notes, before.notes);
  assert.deepEqual(after.marks, before.marks);
  assert.deepEqual(after.status, before.status);
  assert.deepEqual(after.actions.slice(0, before.actions.length), before.actions);
  assert.deepEqual(one(raw, `SELECT * FROM joins WHERE id = ?`, firstJoin.id), firstJoin, 'the old join row is as it was');
  const apart = one(raw, `SELECT kind, kept, absorbed, who, undoes, listings FROM joins ORDER BY id DESC LIMIT 1`);
  assert.deepEqual(apart, { kind: 'apart', kept: 'p_a', absorbed: 'p_b', who: 'him', undoes: firstJoin.id, listings: '["site-a:613"]' });
  assert.deepEqual(all(raw, `SELECT id, merged_into FROM properties ORDER BY id`), [{ id: 'p_a', merged_into: null }, { id: 'p_b', merged_into: null }]);
  assert.deepEqual(all(raw, `SELECT key, property_id FROM listings ORDER BY key`).map((l: any) => l.property_id), ['p_a', 'p_b']);
  assert.equal(one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided, 'different');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM verdicts WHERE current = 1`), n(raw, `SELECT COUNT(DISTINCT property_id) AS n FROM verdicts`));
});

test('what he did on the joined home stays with it when the join is taken apart', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await click(env, '/p/p_a/note', { body: 'before', tap: tap() });
  await answer(env, pair, 'same');
  await click(env, '/p/p_a/note', { body: 'on the joined home', tap: tap() });
  await click(env, '/p/p_a/mark/space', { value: '1', tap: tap() });
  await click(env, '/p/p_a/separate', { listing: 'site-a:613', tap: tap() });
  assert.deepEqual(all(raw, `SELECT property_id, body FROM notes ORDER BY id`),
    [{ property_id: 'p_a', body: 'before' }, { property_id: 'p_a', body: 'on the joined home' }]);
  assert.deepEqual(all(raw, `SELECT property_id, category FROM marks`), [{ property_id: 'p_a', category: 'space' }]);
  const sep = all(raw, `SELECT property_id, screen, data FROM actions WHERE kind = 'same'`).pop();
  assert.equal(sep.property_id, 'p_a');
  assert.equal(sep.screen, 'home');
  assert.deepEqual({ ...JSON.parse(sep.data), evidence: undefined }, { pair, a: 'p_a', b: 'p_b', answer: 'separate', evidence: undefined, undoes: null, listing: 'site-a:613',
    ads: { a: ['site-a:611'], b: ['site-a:613'] }, facts: null });
});

test('Undo takes his answer back to what it was before, and a second Undo changes nothing', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await answer(env, pair, 'same');
  const id = String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);
  for (let i = 0; i < 2; i++) assert.equal((await answer(env, pair, 'undo', { undoes: id })).status, 200);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`), 2, 'one answer, one undo');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`), 0, 'apart again');
  assert.deepEqual(one(raw, `SELECT decided, later_at FROM match_candidates`), { decided: null, later_at: null }, 'open again');
  assert.match(await page(env, '/'), /class="task same"/, 'and asked');
  const undo = JSON.parse(one(raw, `SELECT data FROM actions ORDER BY id DESC LIMIT 1`).data);
  assert.equal(undo.answer, 'undo');
  assert.equal(undo.undoes, Number(id));
});

test('Undo after a change of mind goes back to the answer before, joined or not', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  await answer(env, pair, 'different');
  await answer(env, pair, 'same');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`), 1);
  const id = String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);
  await answer(env, pair, 'undo', { undoes: id });
  assert.equal(one(raw, `SELECT decided FROM match_candidates`).decided, 'different', 'back to two homes, not to open');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`), 0);
  await answer(env, pair, 'later');
  await answer(env, pair, 'undo', { undoes: String(one(raw, `SELECT MAX(id) AS id FROM actions`).id) });
  assert.equal(one(raw, `SELECT decided FROM match_candidates`).decided, 'different');
  assert.equal(one(raw, `SELECT later_at FROM match_candidates`).later_at, null);
});

test('a join the rules made can be taken apart the same way, and is then two homes by his word', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [HOME_A, HOME_B], listings: [AD_A(), AD_B()] });
  await send(env, { run: run(2), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.match(await page(env, '/p/p_a'), /Joined by the rules/);
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-a:613', tap: tap() })).status, 200);
  assert.equal(one(raw, `SELECT merged_into FROM properties WHERE id = 'p_b'`).merged_into, null);
  assert.deepEqual(one(raw, `SELECT a, b, decided FROM match_candidates`), { a: 'p_a', b: 'p_b', decided: 'different' });
  const again = await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.match(again.held[0].reason, /two homes/);
  assert.equal(one(raw, `SELECT merged_into FROM properties WHERE id = 'p_b'`).merged_into, null, 'the run does not join them again');
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-a:611', tap: tap() })).status, 400, 'the first ad of a home is not taken out');
});

test('a join that cannot be made is said in place, and nothing of the click is stored', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [HOME_A, HOME_B, { ...HOME_A, id: 'p_c', lat: 51.0365 }, { ...HOME_A, id: 'p_d', lat: 51.0865 }],
    listings: [AD_A(), AD_B(), listing('site-e:1', 'p_c'), listing('site-e:2', 'p_d')] });
  await send(env, { run: run(2), candidates: [{ a: 'p_a', b: 'p_b' }] });
  const pair = Number(one(raw, `SELECT id FROM match_candidates`).id);
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_c' }, { from: 'p_b', into: 'p_d' }] });
  // He called the two homes the ads are in now two homes, on another pair: his Same home here may not go against that.
  await send(env, { run: run(4), candidates: [{ a: 'p_c', b: 'p_d' }] });
  const other = Number(one(raw, `SELECT id FROM match_candidates WHERE a = 'p_c' AND b = 'p_d'`).id);
  assert.equal((await answer(env, other, 'different')).status, 200);
  const before = where(raw);
  const res = await answer(env, pair, 'same');
  assert.equal(res.status, 200, 'answered in place');
  assert.match(await res.text(), /<b>Not joined\.<\/b> You answered that two of these ads are two homes/);
  assert.deepEqual(where(raw), before, 'no click, no join, nothing moved');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 2, 'only the two of the run');
  const plain = await answer(env, pair, 'same', {}, false);
  assert.equal(plain.status, 303);
  const back = plain.headers.get('location') ?? '';
  assert.match(back, new RegExp(`^/same/${pair}\\?said=answered_two&t=[0-9]{13}#pair-${pair}$`));
  assert.match(await page(env, back.split('#')[0]!), /Not joined/);
  // Changed to Not sure, the same tap would still join site-e:1 and site-e:2, which this pair never showed him: not
  // joined, and said. Answered on the pair that shows them, the two homes are one.
  await answer(env, other, 'later');
  assert.match(await (await answer(env, pair, 'same')).text(), /<b>Not joined\.<\/b> Joining these would also join two ads you were not sure about/);
  assert.match(await (await answer(env, other, 'same')).text(), /<b>Joined\.<\/b>/);
  assert.equal(one(raw, `SELECT merged_into FROM properties WHERE id = 'p_d'`).merged_into, 'p_c');
});

// ---------------------------------------------------------------- one home at an address

test('two homes at one address: his answer states the second one, and both are keyed', async () => {
  const { env, raw } = testDb();
  // Two rows stored before the address key, at one address: the tidying cannot key either.
  for (const id of ['p_x', 'p_y']) raw.prepare(`INSERT INTO properties (id, postcode, street, number, box, first_seen, last_seen) VALUES (?, '2800', 'Modelstraat', '84', NULL, ?, ?)`).run(id, T0 + (id === 'p_y' ? 1 : 0), T0);
  await send(env, { run: run(1), listings: [listing('site-a:1', 'p_x'), listing('site-b:2', 'p_y')], candidates: [{ a: 'p_x', b: 'p_y' }] });
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM properties WHERE address_key IS NOT NULL`), 0);
  const pair = Number(one(raw, `SELECT id FROM match_candidates`).id);
  await answer(env, pair, 'different');
  assert.deepEqual(all(raw, `SELECT id, address_key, address_slot FROM properties ORDER BY id`), [
    { id: 'p_x', address_key: '2800|modelstraat|84|', address_slot: 0 },
    { id: 'p_y', address_key: '2800|modelstraat|84|', address_slot: 1 },
  ]);
});

test('taken apart at an address the kept home holds: the home that comes back takes the next free slot', async () => {
  const { env, raw } = testDb();
  const flat = { postcode: '2800', street: 'Modelstraat', number: '84', box: '0306', status: 'for_sale' };
  await send(env, { run: run(1), properties: [{ id: 'p_k', ...flat }], listings: [listing('site-a:1', 'p_k')] });
  // A second home at the address, stated on purpose in slot 1: the slot the absorbed home cannot take back.
  await send(env, { run: run(2), properties: [{ id: 'p_s', ...flat, address_slot: 1 }, { id: 'p_m', postcode: '2800', street: 'Modelstraat 84', number: '0306', address_slot: 2 }],
    listings: [listing('site-b:2', 'p_s'), listing('site-e:3', 'p_m')] });
  await send(env, { run: run(3), merges: [{ from: 'p_m', into: 'p_k', rule: 'address' }] });
  // Slot 2 is free now: a new home takes it.
  await send(env, { run: run(4), properties: [{ id: 'p_n', ...flat, address_slot: 2 }], listings: [listing('site-a:4', 'p_n')] });
  assert.equal((await click(env, '/p/p_k/separate', { listing: 'site-e:3', tap: tap() })).status, 200);
  assert.deepEqual(all(raw, `SELECT id, address_key, address_slot, merged_into FROM properties ORDER BY address_slot`).map((r: any) => [r.id, r.address_slot, r.merged_into]),
    [['p_k', 0, null], ['p_s', 1, null], ['p_n', 2, null], ['p_m', 3, null]]);
  assert.equal(one(raw, `SELECT address_key FROM properties WHERE id = 'p_m'`).address_key, '2800|modelstraat|84|306');
});

// ---------------------------------------------------------------- the doors

test('without script every answer is a plain form post that comes back to the right place', async () => {
  const { env, raw } = testDb();
  const pair = await seedPair(env, raw);
  const res = await answer(env, pair, 'same', {}, false);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), `/same/${pair}#pair-${pair}`);
  const back = await click(env, '/p/p_a/separate', { listing: 'site-a:613' }, false);
  assert.equal(back.status, 303);
  assert.equal(back.headers.get('location'), '/p/p_a#ads-p_a');
  const fromAnswers = await answer(env, pair, 'same', { from: 'answers' }, false);
  assert.equal(fromAnswers.headers.get('location'), '/same/answers');
  assert.equal((await answer(env, pair, 'maybe')).status, 400);
  assert.equal((await answer(env, 9999, 'same')).status, 404);
  const other = await browse(env, `/same/${pair}`, { method: 'POST', body: new URLSearchParams({ answer: 'same' }),
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-site' } });
  assert.equal(other.status, 403, 'the origin check');
  const anon = await browse(env, `/same/${pair}`, { redirect: 'manual' });
  assert.equal(anon.status, 303, 'his session');
});
