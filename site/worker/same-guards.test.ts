// The guards of the same-home question, each held by a test that fails when the guard is taken
// out: the
// guards of Same home on one home, of Two homes recorded only, of Not sure and of Undo joining
// again; "a pair waits though one side was merged"; "listing rows are unchecked when the batch
// carries merges"; what the run counted replaced by nothing. Here each rule is met by the race
// it exists for, made the same way every time (lib/testdb.ts `between`), or by the statement
// itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apartStatements, type JoinRow } from './joins.ts';
import { changed } from './lib/cache.ts';
import { browse, get, ntfyInbox, post, session, T0, testDb, type Made } from './lib/testdb.ts';

ntfyInbox();
const HOUR = 3_600_000;
type Env = Made['env'];
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, over: object = {}) => ({ id, postcode: '2800', street: 'Voorbeeldstraat', number: null, box: null, lat: 51.0400, lon: 4.4700,
  type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale', ...over });
const ad = (key: string, property_id: string, data: object = {}, over: object = {}) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: `h-${key}`, row_hash: 'r',
    price: 463000, status: 'for_sale', missed_runs: 0, gone: false, ...over };
};
const send = async (env: Env, body: unknown, expect: number | null = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  if (expect !== null) assert.equal(res.status, expect, text);
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* plain words */ }
  return { status: res.status, text, json, held: (json?.held ?? []) as any[] };
};
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...args) as any) });
const all = (raw: any, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...args).map((r: any) => ({ ...r }));
const n = (raw: any, sql: string, ...args: unknown[]) => Number(one(raw, sql, ...args).n);
const pairId = (raw: any, a: string, b: string) => Number(one(raw, `SELECT id FROM match_candidates WHERE a = ? AND b = ?`, ...[a, b].sort()).id);
const where = (raw: any, key: string) => one(raw, `SELECT property_id FROM listings WHERE key = ?`, key).property_id;
const into = (raw: any, id: string) => one(raw, `SELECT merged_into FROM properties WHERE id = ?`, id).merged_into;
const pairRow = (raw: any, pair: number) => one(raw, `SELECT decided, later_at IS NOT NULL AS later, apart FROM match_candidates WHERE id = ?`, pair);
const clicks = (raw: any) => n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`);
const lastClick = (raw: any) => String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);
const chains = (raw: any) => all(raw, `SELECT p.id FROM properties p JOIN properties q ON q.id = p.merged_into WHERE q.merged_into IS NOT NULL`).map((r: any) => r.id);
const lost = (raw: any) => all(raw, `SELECT l.key FROM listings l JOIN properties p ON p.id = l.property_id WHERE p.merged_into IS NOT NULL`).map((r: any) => r.key);

let taps = 0;
async function click(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ tap: `grd-${String(++taps).padStart(8, '0')}`, ...fields })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const answer = (env: Env, pair: number, value: string, extra: Record<string, string> = {}) => click(env, `/same/${pair}`, { answer: value, ...extra });
const page = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const main = (html: string) => html.split(/<main class="main"[^>]*>/)[1]!.split('</main>')[0]!;
const saidIn = (html: string) => (html.match(/<span class="said"><span>(.*?)<\/span><\/span>/) ?? [])[1]?.replace(/<[^>]+>/g, '') ?? '';
const waits = async (env: Env) => /class="task same"/.test(main(await page(env, '/')));

async function seed(env: Env, raw: any, ids = ['a', 'b'], candidates: Array<[string, string]> = [['a', 'b']]) {
  const portal = ['site-a', 'site-e', 'site-b', 'site-c'];
  await send(env, { run: run(1), properties: ids.map((x, i) => home(`p_${x}`, { lat: 51.0400 + i / 100000 })), listings: ids.map((x, i) => ad(`${portal[i]}:${x}`, `p_${x}`)) });
  if (candidates.length) await send(env, { run: run(2), candidates: candidates.map(([a, b]) => ({ a: `p_${a}`, b: `p_${b}`, reason: 'same place', evidence: { distance_m: 10 } })) });
  return candidates.length ? pairId(raw, `p_${candidates[0]![0]}`, `p_${candidates[0]![1]}`) : 0;
}
/** His write is the batch that stores his tap. */
const HIS_WRITE = /INSERT INTO taps/;

// ---------------------------------------------------------------- his click is written against what it was read against

test('two taps on Two homes at once, each with its own id, are one click: the second finds the pair answered', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw);
  made.between(HIS_WRITE, async () => assert.equal((await answer(env, pair, 'different')).status, 200));
  const res = await answer(env, pair, 'different');
  assert.equal(res.status, 200);
  assert.match(saidIn(await res.text()), /Kept as two homes/);
  assert.equal(clicks(raw), 1);
  // The same for Not sure, where nothing else of the pair changes either.
  const m2 = testDb();
  const p2 = await seed(m2.env, m2.raw);
  m2.between(HIS_WRITE, async () => { await answer(m2.env, p2, 'later'); });
  await answer(m2.env, p2, 'later');
  assert.equal(clicks(m2.raw), 1);
});

test('Same home on two ads in one home, while the run places both in a third home: read again, and no join of two empty homes is written', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  made.between(HIS_WRITE, async () => { await send(env, { run: run(4), listings: [ad('site-a:a', 'p_c'), ad('site-e:b', 'p_c')] }); });
  const res = await answer(env, pair, 'same');
  assert.match(saidIn(await res.text()), /Joined\. One home now/);
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-e:b')], ['p_c', 'p_c']);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 0, 'they were one home by then: recorded, and nothing joined');
  assert.deepEqual([into(raw, 'p_a'), into(raw, 'p_b')], [null, null]);
  assert.deepEqual(pairRow(raw, pair), { decided: 'same', later: 0, apart: 0 });
});

test('Two homes while the run joins the two: his answer is not recorded over a join; read again, it takes the join apart', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw);
  made.between(HIS_WRITE, async () => { await send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] }); });
  const res = await answer(env, pair, 'different');
  assert.match(saidIn(await res.text()), /Kept as two homes/);
  assert.deepEqual(pairRow(raw, pair), { decided: 'different', later: 0, apart: 1 });
  assert.equal(into(raw, 'p_b'), null, 'the join the run made meanwhile is taken apart');
  assert.deepEqual(all(raw, `SELECT kind, who FROM joins ORDER BY id`), [{ kind: 'join', who: 'rule' }, { kind: 'apart', who: 'him' }]);
  assert.equal(clicks(raw), 1);
});

test('Not sure while the run joins the two: nothing is set aside over a join, and he is told they are one home', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw);
  made.between(HIS_WRITE, async () => { await send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] }); });
  const res = await answer(env, pair, 'later');
  assert.match(saidIn(await res.text()), /Nothing changed\. These two ads are one home now/);
  assert.deepEqual(pairRow(raw, pair), { decided: null, later: 0, apart: 0 });
  assert.equal(clicks(raw), 0);
  assert.equal(into(raw, 'p_b'), 'p_a');
});

test('Undo of Not this home while the run merges the home it came from into another: no chain, no ad on a home merged away', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b', 'c'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  const [undoes, pair] = [lastClick(raw), pairId(raw, 'p_a', 'p_b')];
  made.between(HIS_WRITE, async () => { await send(env, { run: run(5), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] }); });
  const res = await answer(env, pair, 'undo', { undoes, from: 'home', home: 'p_a' });
  assert.equal(res.status, 200);
  assert.deepEqual(chains(raw), []);
  assert.deepEqual(lost(raw), []);
  assert.equal(into(raw, 'p_a'), 'p_c', 'the run\'s merge stands');
  // Read again, the Undo joins the ad back to where the home it left is now.
  assert.deepEqual([into(raw, 'p_b'), where(raw, 'site-e:b')], ['p_c', 'p_c']);
  assert.deepEqual(pairRow(raw, pair), { decided: null, later: 0, apart: 0 });
});

test('Two homes that would take apart ads he calls the same home in another pair, answered meanwhile: nothing is taken apart, and he is told', async () => {
  const made = testDb();
  const { env, raw } = made;
  const ab = await seed(env, raw, ['a', 'b', 'd']);
  await answer(env, ab, 'same');                                              // B's ad is in A, by his join
  await send(env, { run: run(3), candidates: [{ a: 'p_a', b: 'p_d', reason: 'same place' }] });   // raised about the home as it is: both its ads, and D's
  const ad_ = pairId(raw, 'p_a', 'p_d');
  assert.deepEqual(JSON.parse(one(raw, `SELECT ads_a FROM match_candidates WHERE id = ?`, ad_).ads_a), ['site-a:a', 'site-e:b']);
  // He changes his mind on A,B; in another tab, before that is written, he says Same home on the pair that names both its ads.
  made.between(HIS_WRITE, async () => assert.equal((await answer(env, ad_, 'same')).status, 200));
  const res = await answer(env, ab, 'different');
  assert.match(saidIn(await res.text()), /Not taken apart\. That would also take apart two ads you called the same home/);
  assert.equal(where(raw, 'site-e:b'), where(raw, 'site-a:a'), 'still one home');
  assert.equal(pairRow(raw, ad_).decided, 'same');
  assert.equal(pairRow(raw, ab).decided, 'same', 'his earlier answer stands as it was');
  assert.equal(clicks(raw), 2);
  // Read with nothing in between, the same answer is refused the same way, before any write.
  assert.match(saidIn(await (await answer(env, ab, 'different')).text()), /Not taken apart\. That would also take apart/);
  // On the home's page, where he sees every ad that leaves, Not this home does it and ends that other answer; Undo puts it back.
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200);
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  // That answer named three ads; the two that are left are one home still, so nothing keeps its sides apart.
  assert.deepEqual(pairRow(raw, ad_), { decided: null, later: 0, apart: 0 });
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-b:d')], ['p_a', 'p_a']);
  await answer(env, ab, 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_a' });
  assert.equal(where(raw, 'site-e:b'), 'p_a');
  assert.deepEqual(pairRow(raw, ad_), { decided: 'same', later: 0, apart: 0 });
});

test('Undo, while two more answers of his land on the pair and leave it as it stood: the click it would take back is not his latest, and nothing is taken back', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw);
  await answer(env, pair, 'different');
  const first = lastClick(raw);
  made.between(HIS_WRITE, async () => { await answer(env, pair, 'later'); await answer(env, pair, 'different'); });
  assert.equal((await answer(env, pair, 'undo', { undoes: first })).status, 200);
  assert.deepEqual(pairRow(raw, pair), { decided: 'different', later: 0, apart: 1 });
  assert.equal(clicks(raw), 3);
});

test('Same home while the run sends the pair again about a home that gained an ad: he answered about other ads than it names now, and nothing is stored', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw);
  made.between(HIS_WRITE, async () => {
    await send(env, { run: run(4), listings: [ad('site-f:a2', 'p_a')] });
    await send(env, { run: run(5), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
  });
  const res = await answer(env, pair, 'same');
  assert.match(saidIn(await res.text()), /Nothing changed\. These ads changed while you answered/);
  assert.deepEqual(JSON.parse(one(raw, `SELECT ads_a FROM match_candidates WHERE id = ?`, pair).ads_a), ['site-a:a', 'site-f:a2'], 'not yet answered: about the ads its homes hold now');
  assert.equal(clicks(raw), 0);
  assert.equal(into(raw, 'p_b'), null);
  assert.deepEqual(pairRow(raw, pair), { decided: null, later: 0, apart: 0 });
});

test('Undo of Not this home while the run merges the home that came back, emptied since, into another: the run\'s merge stands, and nothing is joined over it', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b', 'c', 'd'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  const [undoes, pair] = [lastClick(raw), pairId(raw, 'p_a', 'p_b')];
  await send(env, { run: run(4), listings: [ad('site-e:b', 'p_c')] });        // the rules place the ad in a third home: theirs to do
  assert.equal(where(raw, 'site-e:b'), 'p_c');
  made.between(HIS_WRITE, async () => { await send(env, { run: run(5), merges: [{ from: 'p_b', into: 'p_d', rule: 'address' }] }); });
  assert.equal((await answer(env, pair, 'undo', { undoes, from: 'home', home: 'p_a' })).status, 200);
  assert.equal(into(raw, 'p_b'), 'p_d', 'where the run put it');
  assert.deepEqual(all(raw, `SELECT kind, kept, absorbed, who FROM joins ORDER BY id`), [
    { kind: 'join', kept: 'p_a', absorbed: 'p_b', who: 'rule' }, { kind: 'apart', kept: 'p_a', absorbed: 'p_b', who: 'him' }, { kind: 'join', kept: 'p_d', absorbed: 'p_b', who: 'rule' }]);
  assert.deepEqual([chains(raw), lost(raw)], [[], []]);
  assert.deepEqual(pairRow(raw, pair), { decided: null, later: 0, apart: 1 }, 'his answer is taken back; the two ads are in two homes, and only he joins them');
});

test('two taps on Not this home, while between them the ad was taken out and put back: the second takes apart the join that stands, not the one it read', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  made.between(HIS_WRITE, async () => {
    await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
    await answer(env, pairId(raw, 'p_a', 'p_b'), 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_a' });
  });
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200);
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  assert.deepEqual(all(raw, `SELECT id, kind, who, undoes FROM joins ORDER BY id`), [
    { id: 1, kind: 'join', who: 'rule', undoes: null }, { id: 2, kind: 'apart', who: 'him', undoes: 1 },
    { id: 3, kind: 'join', who: 'rule', undoes: null }, { id: 4, kind: 'apart', who: 'him', undoes: 3 }]);
  assert.equal(clicks(raw), 3);
});

test('Not this home while the run places another ad in the home: the list he saw is not the home any more, and nothing is stored', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  made.between(HIS_WRITE, async () => { await send(env, { run: run(4), listings: [ad('site-f:n', 'p_a')] }); });
  const res = await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  assert.match(saidIn(await res.text()), /Nothing changed\. These ads changed while you answered/);
  assert.equal(where(raw, 'site-e:b'), 'p_a');
  assert.equal(clicks(raw), 0);
});

// ---------------------------------------------------------------- the run's batch is written against what it was judged on

/** The answer to a batch that lost a race: 409, to be sent again, naming the rule that refused it. */
async function refused(env: Env, batch: unknown, guard: string) {
  const res = await send(env, batch, 409);
  assert.equal(res.json.again, true);
  assert.equal(res.json.guard, guard, res.text);
}

test('each guard of the run\'s write refuses the batch it exists for, and says which it was', async () => {
  // A listing is not in the home it was read in: his Not this home took it out meanwhile.
  let made = testDb();
  await seed(made.env, made.raw, ['a', 'b'], []);
  await send(made.env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  made.between(/INSERT INTO listings/, ((m) => async () => { await click(m.env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' }); })(made));
  await refused(made.env, { run: run(5), listings: [ad('site-e:b', 'p_a', {}, { price: 1 })] }, 'ad_moved');
  assert.equal(where(made.raw, 'site-e:b'), 'p_b');

  // Ads he called the same home would be in two: his Same home landed, and the ad the row moves did not move with it.
  made = testDb();
  let pair = await seed(made.env, made.raw, ['a', 'b', 'c']);
  await click(made.env, '/p/p_b/note', { body: 'this one', home: 'p_b' });         // B is the home that stays
  made.between(/INSERT INTO listings/, ((m, p) => async () => { await answer(m.env, p, 'same'); })(made, pair));
  await refused(made.env, { run: run(5), listings: [ad('site-e:b', 'p_c')] }, 'same_in_two');
  assert.deepEqual([where(made.raw, 'site-a:a'), where(made.raw, 'site-e:b')], ['p_b', 'p_b']);

  // A home would hold an ad from each side of a pair his word keeps apart: his Two homes landed.
  made = testDb();
  pair = await seed(made.env, made.raw);
  made.between(/INSERT INTO joins/, ((m, p) => async () => { await answer(m.env, p, 'different'); })(made, pair));
  await refused(made.env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] }, 'apart_in_one');
  assert.equal(into(made.raw, 'p_b'), null);

  // The same when he only set the pair aside.
  made = testDb();
  pair = await seed(made.env, made.raw);
  made.between(/INSERT INTO joins/, ((m, p) => async () => { await answer(m.env, p, 'later'); })(made, pair));
  await refused(made.env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] }, 'apart_in_one');
  assert.equal(into(made.raw, 'p_b'), null);

  // The home a merge keeps is not a home of its own any more: his Same home merged it away.
  made = testDb();
  pair = await seed(made.env, made.raw, ['a', 'b', 'c']);
  made.between(/INSERT INTO joins/, ((m, p) => async () => { await answer(m.env, p, 'same'); })(made, pair));
  await refused(made.env, { run: run(4), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] }, 'into_gone');
  assert.deepEqual([chains(made.raw), lost(made.raw), into(made.raw, 'p_c')], [[], [], null]);

  // The home a merge takes away is in another home already: his Same home joined it there meanwhile. Merged on
  // top, its id would point at the run's home while its ad stays where he put it, and his join would stand no more.
  made = testDb();
  pair = await seed(made.env, made.raw, ['a', 'b', 'c']);
  made.between(/INSERT INTO joins/, ((m, p) => async () => { await answer(m.env, p, 'same'); })(made, pair));
  await refused(made.env, { run: run(4), merges: [{ from: 'p_b', into: 'p_c', rule: 'address' }] }, 'from_gone');
  assert.deepEqual([into(made.raw, 'p_b'), where(made.raw, 'site-e:b'), chains(made.raw), lost(made.raw)], ['p_a', 'p_a', [], []], 'his join stands');

  // He did something on the home a merge takes away: it must be the one that stays.
  made = testDb();
  await seed(made.env, made.raw, ['a', 'b'], []);
  made.between(/INSERT INTO joins/, ((m) => async () => { await click(m.env, '/p/p_b/note', { body: 'mine', home: 'p_b' }); })(made));
  const batch = { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] };
  await refused(made.env, batch, 'acted_meanwhile');
  assert.equal(into(made.raw, 'p_b'), null);
  assert.deepEqual((await send(made.env, batch)).held.map((h) => h.his), ['acted'], 'sent again, it is held');
});

test('his marks of what he has read are no answer on a home: a merge that takes it away is made, read before or meanwhile', async () => {
  let made = testDb();
  await seed(made.env, made.raw, ['a', 'b'], []);
  await click(made.env, '/p/p_b/read', { to: 'unread', back: '/p/p_b', home: 'p_b' });
  await click(made.env, '/p/p_b/read', { to: 'read', back: '/p/p_b', home: 'p_b' });
  assert.deepEqual((await send(made.env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] })).held, []);
  assert.equal(into(made.raw, 'p_b'), 'p_a');
  made = testDb();
  await seed(made.env, made.raw, ['a', 'b'], []);
  made.between(/INSERT INTO joins/, ((m) => async () => { await click(m.env, '/p/p_b/read', { to: 'unread', back: '/p/p_b', home: 'p_b' }); })(made));
  assert.deepEqual((await send(made.env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] })).held, []);
  assert.equal(into(made.raw, 'p_b'), 'p_a');
  assert.equal(n(made.raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'unread'`), 1, 'his mark landed, under the id he saw');
});

test('a listing row is held to his answer also when the batch carries merges, and the merges that do not go against him are made', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c', 'd']);
  await answer(env, pair, 'same');
  const res = await send(env, { run: run(4), merges: [{ from: 'p_d', into: 'p_c', rule: 'address' }], listings: [ad('site-e:b', 'p_c')] });
  assert.deepEqual(res.held.map((h) => [h.kind, h.key, h.his]), [['listing', 'site-e:b', 'same']]);
  assert.equal(where(raw, 'site-e:b'), 'p_a');
  assert.equal(into(raw, 'p_d'), 'p_c');
});

// ---------------------------------------------------------------- only he joins what he has answered about

test('a pair he answered about and took back, joined by the rules all along: once its ads are in two homes, only he joins them again', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  await answer(env, pair, 'same');                                  // from a page open since before: recorded
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });      // and taken back: the rules' join stands
  assert.deepEqual(pairRow(raw, pair), { decided: null, later: 0, apart: 0 });
  assert.equal(await waits(env), false, 'one home: there is nothing to ask');
  await send(env, { run: run(4), listings: [ad('site-e:b', 'p_c')] });      // the rules place one of the two elsewhere: theirs to do
  assert.equal(where(raw, 'site-e:b'), 'p_c');
  assert.equal(pairRow(raw, pair).apart, 1, 'from here on his word keeps them apart');
  const back = await send(env, { run: run(5), listings: [ad('site-e:b', 'p_a')] });
  assert.deepEqual(back.held.map((h) => [h.key, h.his]), [['site-e:b', 'taken_back']]);
  assert.equal(where(raw, 'site-e:b'), 'p_c');
});

test('Same home that would also join two ads he was not sure about, one of them never shown on this pair, is not stored: he is told', async () => {
  // Not sure about a and c; the rules merge C into B, which leaves a and c two homes; the
  // pair a,b shows a and b only. His Same home there would have made one home of a, b and c, and lifted his Not sure.
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], [['a', 'c'], ['a', 'b']]);
  const [ac, ab] = [pairId(raw, 'p_a', 'p_c'), pairId(raw, 'p_a', 'p_b')];
  await answer(env, ac, 'later');
  await send(env, { run: run(3), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] });
  assert.equal(where(raw, 'site-b:c'), 'p_b');
  assert.match(saidIn(await (await answer(env, ab, 'same')).text()), /Not joined\. Joining these would also join two ads you were not sure about/);
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-e:b'), where(raw, 'site-b:c')], ['p_a', 'p_b', 'p_b']);
  assert.equal(pairRow(raw, ac).apart, 1, 'his Not sure still holds');
});

test('his own Same home may bring together two ads he had set aside; taken back, they are kept apart again', async () => {
  const { env, raw } = testDb();
  const ab = await seed(env, raw, ['a', 'b', 'c']);
  await answer(env, ab, 'later');
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });      // the rules' to make: A's ad is not beside B's
  await send(env, { run: run(4), candidates: [{ a: 'p_b', b: 'p_c', reason: 'same place' }] });     // and they ask afresh, about the homes as they are
  const bc = pairId(raw, 'p_b', 'p_c');
  assert.equal(await waits(env), true);
  assert.match(saidIn(await (await answer(env, bc, 'same')).text()), /Joined\. One home now/);
  assert.equal(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  assert.equal(pairRow(raw, ab).apart, 0, 'joined by him: no longer kept apart');
  await answer(env, bc, 'undo', { undoes: lastClick(raw) });
  assert.notEqual(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  assert.deepEqual(pairRow(raw, ab), { decided: null, later: 1, apart: 1 }, 'set aside and kept apart, as before');
  assert.equal((await send(env, { run: run(5), merges: [{ from: 'p_b', into: 'p_c', rule: 'address' }] })).held.length, 1);
});

test('a Same home of his that Not this home ended, said again and taken back: the pair is not left as Same over two homes', async () => {
  const { env, raw } = testDb();
  const ab = await seed(env, raw, ['a', 'b', 'c']);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_c', rule: 'address' }] });
  await answer(env, ab, 'same');                                              // his join: the home B's ad is in, into A
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-e:b'), where(raw, 'site-b:c')], ['p_a', 'p_a', 'p_a']);
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });   // the rules' join of B into C is the one that brought it
  const bc = pairId(raw, 'p_b', 'p_c');
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  assert.deepEqual(pairRow(raw, ab), { decided: null, later: 0, apart: 1 }, 'that Same home ended with it');
  // Not sure about B and C, a Same home on A and B, whose page does not show C's ad, would join those two: refused, and
  // said. He answers on the pair that shows both instead, and takes that back.
  await answer(env, bc, 'later');
  assert.match(saidIn(await (await answer(env, ab, 'same')).text()), /Not joined\. Joining these would also join two ads you were not sure about/);
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  assert.match(saidIn(await (await answer(env, bc, 'same')).text()), /Joined\. One home now/);
  assert.equal(where(raw, 'site-e:b'), 'p_a');
  await answer(env, bc, 'undo', { undoes: lastClick(raw) });
  assert.equal(where(raw, 'site-e:b'), 'p_b', 'the join that click made is taken apart');
  assert.deepEqual(pairRow(raw, ab), { decided: null, later: 0, apart: 1 }, 'and the pair A, B is not left as Same over two homes');
});

test('Two homes on two ads that are one home through two joins, either of which could be the one to leave: nothing is taken apart, and he is sent to the home', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'x']);
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_x', rule: 'address' }, { from: 'p_b', into: 'p_x', rule: 'address' }] });
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-e:b')], ['p_x', 'p_x']);
  const res = await answer(env, pair, 'different');
  assert.match(saidIn(await res.text()), /Not taken apart\. These ads were joined through a third home/);
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-e:b'), clicks(raw)], ['p_x', 'p_x', 0]);
});

test('Two homes after his own Same home takes apart the join that Same home made, not an older one of the rules', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'x']);
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_x', rule: 'address' }] });
  await answer(env, pair, 'same');
  const one_ = where(raw, 'site-e:b');
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-b:x')], [one_, one_]);
  assert.match(saidIn(await (await answer(env, pair, 'different')).text()), /Kept as two homes/);
  assert.deepEqual([where(raw, 'site-a:a'), where(raw, 'site-b:x'), where(raw, 'site-e:b')], ['p_x', 'p_x', 'p_b'], 'as they were before he joined them');
  assert.equal(into(raw, 'p_a'), 'p_x', 'the rules\' join stands');
});

// ---------------------------------------------------------------- the statements themselves

test('taking a join apart moves nothing when the home is not in the home it was read in', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  const j = one(raw, `SELECT * FROM joins WHERE kind = 'join'`) as JoinRow;
  const before = JSON.stringify([all(raw, `SELECT id, merged_into, address_slot FROM properties ORDER BY id`), all(raw, `SELECT key, property_id FROM listings ORDER BY key`),
    all(raw, `SELECT * FROM joins`), all(raw, `SELECT * FROM pushes`)]);
  // Statements built for the join as if its home were in p_c: it is in p_a. Run as same.ts runs
  // them: with what changed said in the same batch (lib/cache.ts).
  await env.DB.batch([...apartStatements(env.DB, j, T0 + 9 * HOUR, 0, 'p_c', [], false), changed(env.DB, 'data')]);
  assert.equal(JSON.stringify([all(raw, `SELECT id, merged_into, address_slot FROM properties ORDER BY id`), all(raw, `SELECT key, property_id FROM listings ORDER BY key`),
    all(raw, `SELECT * FROM joins`), all(raw, `SELECT * FROM pushes`)]), before);
  // And an ad the rules placed elsewhere since is not pulled back by a taking apart of the join that once brought it.
  await send(env, { run: run(4), properties: [home('p_b2', { lat: 50.9 })], listings: [ad('site-f:b2', 'p_a')] });
  await send(env, { run: run(5), listings: [ad('site-e:b', 'p_c')] });
  await env.DB.batch([...apartStatements(env.DB, j, T0 + 9 * HOUR, 0, 'p_a', [], false), changed(env.DB, 'data')]);
  assert.equal(where(raw, 'site-e:b'), 'p_c');
  assert.equal(into(raw, 'p_b'), null);
  // Taken apart once, it is not written down as taken apart a second time.
  await env.DB.batch([...apartStatements(env.DB, j, T0 + 10 * HOUR, 0, 'p_a', [], false), changed(env.DB, 'data')]);
  assert.deepEqual(all(raw, `SELECT kind, undoes FROM joins ORDER BY id`), [{ kind: 'join', undoes: null }, { kind: 'apart', undoes: j.id }]);
});

test('a pair he never answered does not wait once the rules merged one of its homes away; what the run counted is kept when it sends none', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  assert.equal(await waits(env), true);
  await send(env, { run: run(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });        // sent again with nothing counted
  assert.deepEqual(JSON.parse(one(raw, `SELECT evidence FROM match_candidates WHERE id = ?`, pair).evidence), { distance_m: 10 });
  await send(env, { run: run(4), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  assert.equal(await waits(env), false);
  assert.doesNotMatch(main(await page(env, '/p/p_b')), /Same home as this ad\?/);
  assert.doesNotMatch(await page(env, '/settings'), /pair of ads to check/);
  // Its page is still there, about the two ads where they are, and can be answered.
  assert.match(main(await page(env, `/same/${pair}`)), /value="same"/);
});

// ---------------------------------------------------------------- what the run reads back, and the reason it sends

test('the run reads when he gave the answer a row reports', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['a', 'c']]);
  const rows = async () => ((await (await get(env, '/api/state?kind=candidates')).json()) as any).rows as any[];
  assert.deepEqual((await rows()).map((r) => [r.a, r.b, r.decided, r.decided_at, r.apart]), [['p_a', 'p_b', null, null, false], ['p_a', 'p_c', null, null, false]]);
  await answer(env, pair, 'different');
  const at = one(raw, `SELECT decided_at FROM match_candidates WHERE id = ?`, pair).decided_at;
  assert.ok(Number.isInteger(at) && at > T0);
  assert.deepEqual((await rows()).find((r) => r.id === pair), { id: pair, a: 'p_a', b: 'p_b', reason: 'same place', decided: 'different', decided_at: at, apart: true, evidence: { distance_m: 10 },
    settled: null, his: true, moved: false });
  await answer(env, pair, 'later');
  assert.deepEqual((await rows()).filter((r) => r.id === pair).map((r) => [r.decided, r.decided_at, r.apart]), [[null, null, true]], 'set aside: no answer, no time, and still his to join');
  await answer(env, pair, 'same');
  const again = one(raw, `SELECT decided_at FROM match_candidates WHERE id = ?`, pair).decided_at;
  assert.deepEqual((await rows()).filter((r) => r.id === pair).map((r) => [r.a, r.b, r.decided, r.decided_at, r.apart]), [['p_a', 'p_b', 'same', again, false]]);
});

test('a question he has not answered takes the reason the run sends last; once he has said anything about it, it never changes', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  const reason = () => one(raw, `SELECT reason FROM match_candidates WHERE id = ?`, pair).reason;
  assert.match(main(await page(env, `/same/${pair}`)), /Both ads are at about the same place on the map\./);
  await send(env, { run: run(3), candidates: [{ a: 'p_b', b: 'p_a', reason: 'same building' }] });
  assert.equal(reason(), 'same building');
  assert.match(main(await page(env, `/same/${pair}`)), /Both ads are in the same building\./);
  for (const [value, n_] of [['later', 4], ['undo', 5], ['different', 6]] as const) {
    await answer(env, pair, value, value === 'undo' ? { undoes: lastClick(raw) } : {});
    await send(env, { run: run(n_), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same certificate, far apart' }] });
    assert.equal(reason(), 'same building', `after ${value}`);
  }
});

test('once he has said anything about a pair, it stays about the ads he was asked about, whatever its homes hold later', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await answer(env, pair, 'later');
  await send(env, { run: run(4), listings: [ad('site-f:a2', 'p_a')] });
  await send(env, { run: run(5), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence: { distance_m: 3 } }] });
  const row = one(raw, `SELECT ads_a, ads_b, evidence FROM match_candidates WHERE id = ?`, pair);
  assert.deepEqual([JSON.parse(row.ads_a), JSON.parse(row.ads_b)], [['site-a:a'], ['site-e:b']]);
  assert.deepEqual(JSON.parse(row.evidence), { distance_m: 3 }, 'what the run counted is refreshed while he has not decided');
});

test('the run reads one row for two homes, with his answer, whichever pair was raised first; and never Same for ads that are in two homes', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'z'], [['a', 'b'], ['b', 'z']]);
  const [x, y] = [pairId(raw, 'p_a', 'p_b'), pairId(raw, 'p_b', 'p_z')];
  await answer(env, y, 'different');
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_z', rule: 'address' }] });     // the unanswered pair is now between the same two homes
  const rows = async () => ((await (await get(env, '/api/state?kind=candidates')).json()) as any).rows as any[];
  assert.deepEqual((await rows()).map((r) => [r.id, r.a, r.b, r.decided, r.apart]), [[y, 'p_b', 'p_z', 'different', true]]);
  assert.ok(x < y, 'the pair without an answer sorts first, and is not the one given');
  // Rows as they could stand in data from before the guards: Same on ads that are in two homes, and an answer on a pair one side of which has no ad.
  const made = testDb();
  const p = await seed(made.env, made.raw);
  made.raw.prepare(`UPDATE match_candidates SET decided = 'same', decided_at = 5, his_at = 5 WHERE id = ?`).run(p);
  const old = ((await (await get(made.env, '/api/state?kind=candidates')).json()) as any).rows as any[];
  assert.deepEqual(old.map((r) => [r.a, r.b, r.decided, r.decided_at, r.apart]), [['p_a', 'p_b', null, null, false]]);
});

test('an address makes a page say a line only for a code of the list, and only for a moment', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  const now = Date.now();
  for (const path of [`/same/${pair}`, '/p/p_a']) {
    for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'nonsense', '<script>alert(1)</script>', 'held_join<b>']) {
      const html = await page(env, `${path}?said=${encodeURIComponent(code)}&t=${now}`);
      assert.equal(saidIn(html), '', `${path} ${code}`);
      assert.doesNotMatch(main(html), /alert\(1\)|native code|function /, `${path} ${code}`);
    }
  }
  assert.match(saidIn(await page(env, `/same/${pair}?said=answered_two&t=${now}`)), /Not joined\. You answered that two of these ads are two homes/);
  assert.equal(saidIn(await page(env, `/same/${pair}?said=answered_two&t=${now - 10 * 60_000}`)), '', 'an old address says nothing');
  assert.equal(saidIn(await page(env, `/same/${pair}?said=answered_two`)), '', 'nor one without its time');
});

test('a reason is never shown as the run wrote it: hostile words in it reach no page', async () => {
  const { env, raw } = testDb();
  const X = 'img."><script>alert(1)<';
  await seed(env, raw, ['a', 'b', 'c'], []);
  await send(env, { run: run(2), candidates: [{ a: 'p_a', b: 'p_b', reason: `same photos on ${X}` }, { a: 'p_a', b: 'p_c', reason: X }] });
  const [ab, ac] = [pairId(raw, 'p_a', 'p_b'), pairId(raw, 'p_a', 'p_c')];
  assert.equal(one(raw, `SELECT reason FROM match_candidates WHERE id = ?`, ac).reason, X, 'stored as sent');
  await answer(env, ac, 'later');
  const shown = async (path: string) => {
    const res = await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } });
    assert.equal(res.status, 200, path);
    const html = (await res.text()).replace(/<script nonce="[^"]+">[\s\S]*?<\/script>/g, '');
    assert.doesNotMatch(html, /<script>alert|alert\(1\)|img\."/, path);
    return html;
  };
  for (const path of ['/', '/same', `/same/${ab}`, `/same/${ac}`, '/same/answers', '/p/p_a', '/p/p_b', '/p/p_c', '/settings', '/all', '/health']) await shown(path);
  assert.match(await shown('/all'), /p=p_a"/, 'and the list had homes on it');
  assert.match(main(await shown(`/same/${ab}`)), /<p class="why">The rules could not tell whether these are one home\.<\/p>/, 'a reason without a sentence of its own gets the one that claims nothing');
  // The parts a tap puts in place, and the run's own read, which is JSON.
  const part = await (await answer(env, ab, 'different')).text();
  assert.doesNotMatch(part, /<script>alert|img\."/);
  const res = await get(env, '/api/state?kind=candidates');
  assert.match(res.headers.get('content-type') ?? '', /application\/json/);
  assert.equal(((await res.json()) as any).rows.find((r: any) => r.id === ac).reason, X);
});
