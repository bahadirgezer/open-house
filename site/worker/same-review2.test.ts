// The same-home question, each case a sequence of taps and runs:
// through POST /api/ingest and the page routes, on real SQL. His answer is about
// ads and is stored on ads; what he said is checked in the write, not before it; the run is
// never blocked by his answers and never overrides them. A race is made the same way every
// time: `between` runs a whole second request between two calls of the first (lib/testdb.ts).

import { test } from 'node:test';
import { SAME_THUMB } from './lib/html.ts';
import assert from 'node:assert/strict';
import { browse, get, ntfyInbox, post, session, T0, testDb, type Made } from './lib/testdb.ts';

ntfyInbox();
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
const PICS = (who: string) => ['1', '2', '3'].map((f) => `https://img.test/${who}/${f}.jpg`);

/** A batch as the run sends it; `expect` null takes any answer. */
const send = async (env: Env, body: unknown, expect: number | null = 200) => {
  const res = await post(env, '/api/ingest', body);
  const text = await res.text();
  if (expect !== null) assert.equal(res.status, expect, text);
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* a refusal in plain words */ }
  return { status: res.status, text, json, held: (json?.held ?? []) as any[] };
};
const one = (raw: any, sql: string, ...args: unknown[]) => ({ ...(raw.prepare(sql).get(...args) as any) });
const all = (raw: any, sql: string, ...args: unknown[]) => raw.prepare(sql).all(...args).map((r: any) => ({ ...r }));
const n = (raw: any, sql: string, ...args: unknown[]) => Number(one(raw, sql, ...args).n);
const pairId = (raw: any, a: string, b: string) => Number(one(raw, `SELECT id FROM match_candidates WHERE a = ? AND b = ?`, ...[a, b].sort()).id);
const where = (raw: any, key: string) => one(raw, `SELECT property_id FROM listings WHERE key = ?`, key).property_id;
const into = (raw: any, id: string) => one(raw, `SELECT merged_into FROM properties WHERE id = ?`, id).merged_into;
const decided = (raw: any, pair: number) => one(raw, `SELECT decided FROM match_candidates WHERE id = ?`, pair).decided;
const clicks = (raw: any) => n(raw, `SELECT COUNT(*) AS n FROM actions WHERE kind = 'same'`);
const lastClick = (raw: any) => String(one(raw, `SELECT MAX(id) AS id FROM actions`).id);

let taps = 0;
const tap = () => `rv2-${String(++taps).padStart(8, '0')}`;
async function click(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ tap: tap(), ...fields })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body,
    headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const answer = (env: Env, pair: number, value: string, extra: Record<string, string> = {}, live = true) => click(env, `/same/${pair}`, { answer: value, ...extra }, live);
const page = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const main = (html: string) => html.split(/<main class="main"[^>]*>/)[1]!.split('</main>')[0]!;
const strip = (s: string) => s.replace(/<input[^>]*>/g, '').replace(/<img[^>]*>/g, '').replace(/\s+/g, ' ');
const saidIn = (html: string) => (html.match(/<span class="said"><span>(.*?)<\/span><\/span>/) ?? [])[1]?.replace(/<[^>]+>/g, '') ?? '';
const adsOf = (html: string, id: string) => strip((html.match(new RegExp(`<section class="adsec" id="ads-${id}"[^]*?</section>`)) ?? [''])[0]);
const waits = async (env: Env) => /class="task same"/.test(main(await page(env, '/')));

/** Homes p_a, p_b (and more), one ad each on its own portal, and the pairs the rules were unsure of. */
async function seed(env: Env, raw: any, ids = ['a', 'b'], candidates: Array<[string, string]> = [['a', 'b']], over: Record<string, object> = {}) {
  const portal = ['site-a', 'site-e', 'site-b', 'site-c', 'site-f', 'site-g'];
  await send(env, { run: run(1), properties: ids.map((x, i) => home(`p_${x}`, { lat: 50.9966 + i / 100000, ...over[x] })),
    listings: ids.map((x, i) => ad(`${portal[i]}:${x}`, `p_${x}`, { photos: PICS(x), agency: 'MODELA' })) });
  if (candidates.length) await send(env, { run: run(2), candidates: candidates.map(([a, b]) => ({ a: `p_${a}`, b: `p_${b}`, reason: 'same place' })) });
  return candidates.length ? pairId(raw, `p_${candidates[0]![0]}`, `p_${candidates[0]![1]}`) : 0;
}

/** What must hold whatever happened: no chain of merges, no ad on a home merged away, no home
 *  holding an ad from each side of a pair his word keeps apart, and the ads he called the same
 *  home in one home. */
function broken(raw: any): string[] {
  const out: string[] = [];
  const chain = all(raw, `SELECT p.id, p.merged_into FROM properties p JOIN properties q ON q.id = p.merged_into WHERE q.merged_into IS NOT NULL`);
  if (chain.length) out.push(`chain: ${JSON.stringify(chain)}`);
  const lost = all(raw, `SELECT l.key, l.property_id FROM listings l JOIN properties p ON p.id = l.property_id WHERE p.merged_into IS NOT NULL`);
  if (lost.length) out.push(`ad on a merged-away home: ${JSON.stringify(lost)}`);
  for (const d of all(raw, `SELECT id, decided, apart, ads_a, ads_b FROM match_candidates WHERE apart = 1 OR decided = 'same'`)) {
    const at = (keys: string) => (JSON.parse(keys) as string[]).map((k) => one(raw, `SELECT property_id FROM listings WHERE key = ?`, k).property_id).filter(Boolean);
    const [ha, hb] = [at(d.ads_a), at(d.ads_b)];
    if (d.apart === 1 && ha.some((h) => hb.includes(h))) out.push(`pair ${d.id} is kept apart by his word, and one home holds an ad from each side`);
    if (d.decided === 'same' && new Set([...ha, ...hb]).size > 1) out.push(`pair ${d.id}: he said same home, and its ads are in ${[...new Set([...ha, ...hb])].join(', ')}`);
  }
  return out;
}

// ---------------------------------------------------------------- 1. his tap while the run's batch is being stored

test('1. his Two homes lands while the run\'s merge of those two is being stored: the batch stores nothing, and sent again the merge is held', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw);
  made.between(/INSERT INTO joins/, async () => assert.equal((await answer(env, pair, 'different')).status, 200));
  const batch = { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] };
  const first = await send(env, batch, 409);
  assert.match(first.text, /send (the batch|it) again/);
  assert.equal(into(raw, 'p_b'), null, 'the merge was not stored');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins`), 0);
  assert.equal(decided(raw, pair), 'different', 'his answer was');
  const again = await send(env, batch);
  assert.equal(into(raw, 'p_b'), null);
  assert.equal(again.held.length, 1);
  assert.deepEqual([again.held[0].kind, again.held[0].from, again.held[0].into, again.held[0].pair], ['merge', 'p_b', 'p_a', pair]);
  assert.deepEqual(broken(raw), []);
});

test('1. his Not this home lands while a listing row for that ad is being stored: the ad is not put back', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b', 'c'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  made.between(/INSERT INTO listings/, async () => assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200));
  const batch = { run: run(5), listings: [ad('site-e:b', 'p_a', {}, { price: 458000 })] };
  await send(env, batch, 409);
  assert.equal(where(raw, 'site-e:b'), 'p_b', 'he took it out, and it is out');
  assert.equal(one(raw, `SELECT price FROM listings WHERE key = 'site-e:b'`).price, 463000, 'nothing of the batch was stored');
  const again = await send(env, batch);
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  assert.equal(one(raw, `SELECT price FROM listings WHERE key = 'site-e:b'`).price, 458000, 'the price of the row is stored, on the ad where his answer keeps it');
  assert.deepEqual([again.held[0].kind, again.held[0].key, again.held[0].property_id, again.held[0].wanted], ['listing', 'site-e:b', 'p_b', 'p_a']);
  assert.deepEqual(broken(raw), []);
});

test('1. his Same home lands while a listing row that moves one of the two ads away is being stored: the ads stay together', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  made.between(/INSERT INTO listings/, async () => assert.equal((await answer(env, pair, 'same')).status, 200));
  const batch = { run: run(5), listings: [ad('site-e:b', 'p_c')] };
  await send(env, batch, 409);
  assert.equal(decided(raw, pair), 'same');
  assert.equal(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  const again = await send(env, batch);
  assert.equal(where(raw, 'site-e:b'), where(raw, 'site-a:a'), 'still one home');
  assert.equal(again.held[0].key, 'site-e:b');
  assert.deepEqual(broken(raw), []);
});

test('1. his Same home merges a home away while the run merges another home into it: no home is left pointing at a home merged away', async () => {
  const made = testDb();
  const { env, raw } = made;
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  made.between(/INSERT INTO joins/, async () => assert.equal((await answer(env, pair, 'same')).status, 200));
  const batch = { run: run(4), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] };
  await send(env, batch, 409);
  assert.equal(into(raw, 'p_b'), 'p_a', 'his join stands');
  assert.equal(into(raw, 'p_c'), null, 'and the run\'s merge into the home that went was not stored');
  assert.equal(where(raw, 'site-b:c'), 'p_c');
  assert.deepEqual(broken(raw), []);
  const again = await send(env, batch, 400);       // the home it names is not a home of its own any more: the rules use the id it lives under
  assert.match(again.text, /p_b is itself merged into p_a/);
});

test('1. the run merges a home into one side while he says Same home: his join does not bring together two ads he called two homes', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b', 'c'], [['a', 'b'], ['a', 'c']]);
  const [ab, ac] = [pairId(raw, 'p_a', 'p_b'), pairId(raw, 'p_a', 'p_c')];
  await answer(env, ac, 'different');
  // Between his read and his write the run merges C into B: allowed, A and C stay two homes.
  made.between(/INSERT INTO taps/, async () => { await send(env, { run: run(4), merges: [{ from: 'p_c', into: 'p_b', rule: 'address' }] }); });
  const res = await answer(env, ab, 'same');
  assert.equal(res.status, 200);
  assert.equal(into(raw, 'p_c'), 'p_b', 'the run\'s merge landed');
  assert.notEqual(where(raw, 'site-a:a'), where(raw, 'site-b:c'), 'A and C are still two homes');
  assert.equal(decided(raw, ab), null, 'and his Same home was not stored');
  assert.match(saidIn(await res.text()), /Not joined\. You answered that two of these ads are two homes/);
  assert.deepEqual(broken(raw), []);
});

// ---------------------------------------------------------------- 2. his answer is about ads

test('2. Same home from a page drawn before the run moved one ad joins the homes the two ads are in now', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  const seen = main(await page(env, `/same/${pair}`));
  assert.match(seen, /name="ads_a" value="site-a:a"/, 'the form names the ads of both sides');
  assert.match(seen, /name="ads_b" value="site-e:b"/);
  await send(env, { run: run(4), listings: [ad('site-e:b', 'p_c')] });          // the rules place B's ad in C: nothing of his says otherwise
  const res = await answer(env, pair, 'same', { ads_a: 'site-a:a', ads_b: 'site-e:b' });
  assert.match(saidIn(await res.text()), /Joined\. One home now, with both ads/);
  assert.equal(where(raw, 'site-e:b'), where(raw, 'site-a:a'), 'and that is true: both ads are in one home');
  assert.deepEqual(JSON.parse(one(raw, `SELECT data FROM actions WHERE kind = 'same' ORDER BY id DESC LIMIT 1`).data).ads, { a: ['site-a:a'], b: ['site-e:b'] }, 'the click names the ads');
  assert.deepEqual(broken(raw), []);
});

test('2. Two homes from such a page holds for the two ads wherever they are: a listing row cannot put one beside the other', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await send(env, { run: run(4), listings: [ad('site-e:b', 'p_c')] });
  assert.match(saidIn(await (await answer(env, pair, 'different', { ads_a: 'site-a:a', ads_b: 'site-e:b' })).text()), /Kept as two homes/);
  const res = await send(env, { run: run(5), listings: [ad('site-e:b', 'p_a', {}, { price: 1 })] });
  assert.equal(where(raw, 'site-e:b'), 'p_c', 'the ad stays where it was');
  assert.equal(res.held.length, 1);
  assert.equal(res.held[0].pair, pair);
  assert.deepEqual(broken(raw), []);
});

test('2. one batch cannot route around Two homes: a merge of one side and a listing row for the other into the same third home', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'e']);
  await answer(env, pair, 'different');
  const res = await send(env, { run: run(4), merges: [{ from: 'p_a', into: 'p_e', rule: 'address' }], listings: [ad('site-e:b', 'p_e')] });
  assert.notEqual(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  assert.equal(into(raw, 'p_a'), 'p_e', 'the merge is the run\'s to make');
  assert.equal(where(raw, 'site-e:b'), 'p_b', 'the ad stays in the home his answer keeps it in');
  assert.deepEqual(res.held.map((h) => [h.kind, h.key, h.pair]), [['listing', 'site-e:b', pair]]);
  assert.deepEqual(broken(raw), []);
});

test('2. Not this home holds for the ad after the rules merge its home away: the ad he took out never comes back beside the other', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'e', 'f'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.equal((await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).status, 200);
  await send(env, { run: run(4), listings: [ad('site-e:b', 'p_e')] });                    // to a home that holds no ad of the other side: the run's to make
  assert.equal(where(raw, 'site-e:b'), 'p_e');
  await send(env, { run: run(5), merges: [{ from: 'p_b', into: 'p_e', rule: 'address' }] });
  const res = await send(env, { run: run(6), merges: [{ from: 'p_a', into: 'p_f', rule: 'address' }], listings: [ad('site-e:b', 'p_f')] });
  assert.notEqual(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  assert.equal(res.held.length, 1);
  assert.deepEqual(broken(raw), []);
  // And the page of the home says nothing that is not so: the ad is not listed under the home he took it out of.
  assert.doesNotMatch(adsOf(main(await page(env, '/p/p_f')), 'p_f'), /Site E/);
});

test('2. an answer from a form that shows other ads than the pair has now stores nothing and says so', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  // The rules find a second ad of home A and ask about the pair again: it is about three ads now.
  await send(env, { run: run(3), listings: [ad('site-c:a2', 'p_a')], candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
  assert.deepEqual(JSON.parse(one(raw, `SELECT ads_a FROM match_candidates WHERE id = ?`, pair).ads_a), ['site-a:a', 'site-c:a2']);
  for (const value of ['same', 'different', 'later']) {
    const res = await answer(env, pair, value, { ads_a: 'site-a:a', ads_b: 'site-e:b' });
    const reply = await res.text();
    assert.match(saidIn(reply), /These ads changed while you answered/, value);
    // "This is how they stand now": the reply also redraws what the page shows of the two sides, with every ad the form now names.
    const shown = (reply.split(`id="shown-${pair}"`)[1] ?? '').split('<section')[0]!;
    assert.match(shown, /Site A[\s\S]*Site C[\s\S]*Site E/, value);
    assert.equal((shown.match(/Open ad/g) ?? []).length, 3, value);
  }
  assert.equal(clicks(raw), 0);
  assert.equal(into(raw, 'p_b'), null);
  // The page itself names every ad of a side, and its forms name the same ads.
  const whole = main(await page(env, `/same/${pair}`));
  assert.match(whole, new RegExp(`id="shown-${pair}"`));
  assert.equal((whole.split(`id="shown-${pair}"`)[1]!.split('<section')[0]!.match(/Open ad/g) ?? []).length, 3);
  assert.match(whole, /name="ads_a" value="site-a:a,site-c:a2"/);
  // Without the ads at all (a page from before the forms named them) it is the same.
  assert.match(saidIn(await (await answer(env, pair, 'same', { ads_a: '', ads_b: '' })).text()), /These ads changed/);
  assert.equal(clicks(raw), 0);
  // Once he has answered, the run's later rows never change which ads his answer is about.
  await answer(env, pair, 'different');
  await send(env, { run: run(4), listings: [ad('site-f:a3', 'p_a')], candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
  assert.deepEqual(JSON.parse(one(raw, `SELECT ads_a FROM match_candidates WHERE id = ?`, pair).ads_a), ['site-a:a', 'site-c:a2']);
});

test('2. a side with no ad is never asked about, and an answer about it is refused', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  assert.equal(await waits(env), true);
  await send(env, { run: run(4), listings: [ad('site-e:b', 'p_c')] });          // B's only ad is placed in C
  assert.equal(await waits(env), false, 'the rules moved an ad of a pair he never answered: it is not asked as it was');
  // The rules ask about A and B again: B has no ad.
  await send(env, { run: run(5), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
  assert.equal(one(raw, `SELECT ads_b FROM match_candidates WHERE id = ?`, pair).ads_b, '[]');
  assert.equal(await waits(env), false);
  assert.doesNotMatch(main(await page(env, '/p/p_a')), /Same home as this ad\?/);
  for (const value of ['same', 'different', 'later']) {
    const res = await answer(env, pair, value);
    assert.match(saidIn(await res.text()), /Nothing changed\. One of these two has no ad/, value);
  }
  assert.equal(clicks(raw), 0);
  assert.equal(into(raw, 'p_b'), null);
});

// ---------------------------------------------------------------- 3. a double tap is one tap

test('3. Same home tapped twice is one click, and Undo takes it back', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await answer(env, pair, 'same');
  const second = await answer(env, pair, 'same');                 // its own tap id, as a page without the hold would send it
  const html = await second.text();
  assert.equal(clicks(raw), 1, 'the second tap changed nothing and wrote nothing');
  assert.match(saidIn(html), /Joined\. One home now/);
  const undoes = (html.match(/name="undoes" value="(\d+)"/) ?? [])[1];
  assert.equal(undoes, lastClick(raw), 'the reply carries the Undo of the click that made it');
  const after = await (await answer(env, pair, 'undo', { undoes: undoes! })).text();
  assert.equal(into(raw, 'p_b'), null, 'two homes again');
  assert.equal(decided(raw, pair), null);
  assert.doesNotMatch(after, /Your answer: same home/);
});

test('3. Two homes tapped twice on a joined pair is one click, and Undo joins them again; Not sure twice is one click too', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  await answer(env, pair, 'different');
  const second = await answer(env, pair, 'different');
  assert.equal(clicks(raw), 1);
  const undoes = ((await second.text()).match(/name="undoes" value="(\d+)"/) ?? [])[1];
  await answer(env, pair, 'undo', { undoes: undoes! });
  assert.equal(into(raw, 'p_b'), 'p_a', 'joined again');
  const { env: e2, raw: r2 } = testDb();
  const p2 = await seed(e2, r2);
  await answer(e2, p2, 'later');
  await answer(e2, p2, 'later');
  assert.equal(clicks(r2), 1);
});

test('3. Not this home tapped twice: one click, and the second reply shows the ad out with its Undo, not "Nothing changed"', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  const second = await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' });
  const whole = await second.text();
  const html = adsOf(whole, 'p_a');
  assert.equal(second.status, 200);
  assert.equal(clicks(raw), 1);
  assert.match(html, /Its own home again, just now/);
  assert.match(whole, new RegExp(`name="undoes" value="${lastClick(raw)}"`), 'the Undo of the click that took it out');
  assert.doesNotMatch(html, /Nothing changed/);
  // From a list that is simply old (no click of his took it out just now), it is said.
  const { env: e2, raw: r2 } = testDb();
  await seed(e2, r2, ['a', 'b', 'c'], []);
  await send(e2, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  await send(e2, { run: run(4), listings: [ad('site-e:b', 'p_c')] });           // the rules placed it elsewhere
  const stale = await click(e2, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' });
  assert.match(await stale.text(), /Nothing changed\.<\/b> That ad is not part of this home/);
  assert.equal(clicks(r2), 0);
});

test('3. the page does not send a second submit of an answer while the first is waiting', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c'], [['a', 'b']]);
  await send(env, { run: run(3), merges: [{ from: 'p_c', into: 'p_a', rule: 'address' }] });
  const whole = await page(env, `/same/${pair}`);
  const forms = main(whole).match(/<form[^>]+action="\/same\/\d+"[^>]*>/g)!;
  assert.ok(forms.length >= 2);
  for (const f of forms) assert.match(f, /data-once/);
  for (const f of main(await page(env, '/p/p_a')).match(/<form[^>]+action="\/p\/p_a\/separate"[^>]*>/g)!) assert.match(f, /data-once/);
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(whole)![1]!;
  // Only a repeat of the same tap (the same form, saying the same) is held while the first waits:
  // another tap of the part, his change of mind, is queued behind it.
  assert.match(js, /const sig=f\.hasAttribute\('data-once'\)\?f\.getAttribute\('action'\)\+'\?'\+Array\.from\(body\)\.filter\(\(\[n\]\)=>n!=='tap'&&n!=='home'\)/,
    'what a tap says is its form and everything it sends but its id and the page\'s home');
  // A repeat is the same as the last tap of the part: Same, Two homes, Same is three taps.
  assert.match(js, new RegExp(`if\\(o&&o\\.sig===sig&&\\(now-o\\.at<${SAME_THUMB}\\|\\|all\\(\\)\\.some\\(x=>x\\.part===p\\.id&&x\\.sig===sig\\)\\)\\)return;`),
    'a form marked data-once holds the last tap of its part again, while it waits or just after');
  assert.match(js, /Q\.push\(\.\.\.back,\{[^}]*,sig[,}]/, 'and a tap on its way says what it says');
  assert.doesNotThrow(() => new Function(js));
});

test('3b. a second touch just after the reply is the same thumb: an answer about two ads sends nothing for a moment after a tap of its part', async () => {
  // On a fast connection the reply lands within 10 ms, and the section is drawn again before a
  // thumb's second touch (70 ms later): that touch fell on the Undo now standing where Not this
  // home was, and took his answer back.
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b'], [['a', 'b']]);
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await page(env, `/same/${pair}`))![1]!;
  assert.ok(SAME_THUMB >= 400 && SAME_THUMB <= 1000, 'longer than a double tap, shorter than reading the answer and deciding to take it back');
  assert.match(js, /once\[p\.id\]=\{at:now,sig\}/, 'the last tap of its part is kept');
  // And that long after the part is drawn again, whatever is tapped: a touch then fell on what the
  // redraw put there, unseen (the Undo where Not this home was).
  // Only a touch that falls where another control stood before the redraw:
  // a button that did not move is his to tap at once.
  assert.match(js, new RegExp(`if\\(r&&now-r\\.at<${SAME_THUMB}&&b&&!stood\\(r,f,b\\)\\)return;`), 'held that long after the part is redrawn, for a control that moved or is new');
  assert.match(js, /function stood\(r,f,b\)\{/, 'what stood under the touch before the redraw is looked up');
  assert.match(js, /settle\(old\.id\);settle\(id\);redrawn\[id\]=redrawn\[old\.id\]=\{at:Date\.now\(\),was:placed\(old\)\};/, 'a redraw keeps its moment and where each control of the part stood');
  assert.doesNotThrow(() => new Function(js));
});

// ---------------------------------------------------------------- 4. Not this home takes out the innermost join

test('4. Not this home, Undo, Not this home beside the same ad takes out that ad only, both times', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  await send(env, { run: run(4), merges: [{ from: 'p_a', into: 'p_c', rule: 'place and facts' }] });
  const buttons = async () => [...main(await page(env, '/p/p_c')).matchAll(/name="listing" value="([^"]+)"><button class="sep">Not this home<span class="vh">: ([^<]*)</g)].map((m) => `${m[1]}: ${m[2]}`);
  assert.deepEqual(await buttons(), ['site-a:a: the Site A and Site E ads', 'site-e:b: the Site E ad']);
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-e:b', home: 'p_c' })).status, 200);
  assert.deepEqual([where(raw, 'site-e:b'), where(raw, 'site-a:a')], ['p_b', 'p_c']);
  const pair = pairId(raw, 'p_a', 'p_b');
  assert.equal((await answer(env, pair, 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_c' })).status, 200);
  assert.deepEqual([where(raw, 'site-e:b'), where(raw, 'site-a:a')], ['p_c', 'p_c']);
  assert.deepEqual(await buttons(), ['site-a:a: the Site A and Site E ads', 'site-e:b: the Site E ad'], 'the button beside the Site E ad still names that ad only');
  assert.equal((await click(env, '/p/p_c/separate', { listing: 'site-e:b', home: 'p_c' })).status, 200);
  assert.deepEqual([where(raw, 'site-e:b'), where(raw, 'site-a:a')], ['p_b', 'p_c'], 'the Site E ad left, and nothing else');
  assert.equal(into(raw, 'p_a'), 'p_c');
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM match_candidates WHERE a = 'p_a' AND b = 'p_c'`), 0, 'no answer about A and C was recorded: he gave none');
  await send(env, { run: run(6), merges: [{ from: 'p_a', into: 'p_c', rule: 'place and facts' }] });      // sent again, as every run does: not refused
  assert.deepEqual(broken(raw), []);
});

// ---------------------------------------------------------------- 5 and 6. Not sure, and an answer after the rules moved a side

test('5. Not sure after taking an ad out does not hand it back to the rules: their merge is held, and the line on the page is true', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  const pair = pairId(raw, 'p_a', 'p_b');
  assert.match(saidIn(await (await answer(env, pair, 'later')).text()), /Asked again if either ad changes/);
  const res = await send(env, { run: run(5), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  assert.equal(into(raw, 'p_b'), null, 'the ad is not back');
  assert.deepEqual(res.held.map((h) => [h.kind, h.from, h.into, h.pair]), [['merge', 'p_b', 'p_a', pair]]);
  assert.equal(await waits(env), false, 'set aside');
  // A listing row is no way around it either.
  const row = await send(env, { run: run(6), listings: [ad('site-e:b', 'p_a')] });
  assert.equal(where(raw, 'site-e:b'), 'p_b');
  assert.equal(row.held.length, 1);
  // And it is asked again when an ad changes.
  await send(env, { run: run(7), properties: [home('p_b', { lat: 50.99661, price: 450000 })], listings: [ad('site-e:b', 'p_b', { photos: PICS('b'), agency: 'MODELA' }, { price: 450000 })] });
  assert.equal(await waits(env), true);
  assert.deepEqual(broken(raw), []);
});

test('5. an answer he took back does not hand the pair to the rules either: only he joins two ads he has answered about', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  await answer(env, pair, 'different');
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.equal(decided(raw, pair), null);
  const res = await send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }] });
  assert.equal(into(raw, 'p_b'), null);
  assert.equal(res.held.length, 1);
  assert.equal(await waits(env), true, 'and he is asked');
  assert.equal((await answer(env, pair, 'same')).status, 200);
  assert.equal(into(raw, 'p_b'), 'p_a', 'he joins them himself');
});

test('6. after a rule merged one side he can still change his Two homes: all three answers work on the ads where they are now', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await answer(env, pair, 'different');
  await send(env, { run: run(4), merges: [{ from: 'p_a', into: 'p_c', rule: 'address' }] });
  const shown = main(await page(env, `/same/${pair}`));
  assert.match(shown, /Site A/); assert.match(shown, /Site E/);
  // Not sure takes his answer back; the run's new pair between the homes as they are now is then stored, and he is asked afresh.
  assert.match(saidIn(await (await answer(env, pair, 'later')).text()), /Asked again if either ad changes/);
  assert.equal(decided(raw, pair), null);
  await send(env, { run: run(5), candidates: [{ a: 'p_b', b: 'p_c', reason: 'same place' }] });
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM match_candidates WHERE a = 'p_b' AND b = 'p_c'`), 1);
  assert.equal(await waits(env), true);
  // Same home joins the homes the two ads are in now.
  assert.match(saidIn(await (await answer(env, pair, 'same')).text()), /Joined\. One home now/);
  assert.equal(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  assert.equal(decided(raw, pair), 'same');
  // And Two homes takes that join apart again.
  assert.match(saidIn(await (await answer(env, pair, 'different')).text()), /Kept as two homes/);
  assert.notEqual(where(raw, 'site-e:b'), where(raw, 'site-a:a'));
  assert.deepEqual(broken(raw), []);
});

// ---------------------------------------------------------------- 7. one answer per pair for the run

test('7. the run reads one row per pair of homes, his latest standing answer; a Same he later split is not given as Same', async () => {
  const { env, raw } = testDb();
  await send(env, { run: run(1), properties: [home('p_a'), home('p_c', { lat: 50.99661 }), home('p_b', { lat: 50.99662 })],
    listings: [ad('site-a:a', 'p_a'), ad('site-e:c', 'p_c'), ad('site-b:b', 'p_b')] });
  await send(env, { run: run(2), candidates: [{ a: 'p_a', b: 'p_c', reason: 'same place' }] });
  const pair = pairId(raw, 'p_a', 'p_c');
  await send(env, { run: run(3), merges: [{ from: 'p_a', into: 'p_b', rule: 'address' }, { from: 'p_c', into: 'p_b', rule: 'address' }] });
  await answer(env, pair, 'same');                      // a page open since before: recorded, they are one home
  assert.equal(decided(raw, pair), 'same');
  assert.equal((await click(env, '/p/p_b/separate', { listing: 'site-a:a', home: 'p_b' })).status, 200);
  assert.equal(where(raw, 'site-a:a'), 'p_a');
  const rows = ((await (await get(env, '/api/state?kind=candidates')).json()) as any).rows as any[];
  const keys = rows.map((r) => `${r.a},${r.b}`);
  assert.equal(new Set(keys).size, keys.length, `one row per pair of homes: ${keys.join(' | ')}`);
  assert.deepEqual(rows.filter((r) => r.decided === 'same').map((r) => [r.a, r.b]).filter(([a, b]) => into(raw, a) !== b && into(raw, b) !== a && into(raw, a) === null && into(raw, b) === null), [],
    'no two homes of their own are given as the same home');
  assert.equal(rows.find((r) => r.a === 'p_a' && r.b === 'p_b')?.decided, 'different');
  assert.notEqual(decided(raw, pair), 'same', 'the Same he split by taking the ad out does not stand');
  // A merge the rules plan from an answer that no longer stands is held, not refused.
  const res = await send(env, { run: run(6), merges: [{ from: 'p_a', into: 'p_b', rule: 'you said so' }] });
  assert.equal(res.held.length, 1);
  assert.equal(into(raw, 'p_a'), null);
  // Undo of the taking out puts his Same back.
  const q = pairId(raw, 'p_a', 'p_b');
  await answer(env, q, 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_b' });
  assert.equal(where(raw, 'site-a:a'), 'p_b');
  assert.equal(decided(raw, pair), 'same');
  assert.deepEqual(broken(raw), []);
});

// ---------------------------------------------------------------- 8. only the ads he named; held, not refused

test('8. his Same home holds the ads he was shown, not an ad the run adds later', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await answer(env, pair, 'same');
  await send(env, { run: run(4), listings: [ad('site-c:new', 'p_a')] });                 // the rules place a new ad in A
  const res = await send(env, { run: run(5), listings: [ad('site-c:new', 'p_c')] });      // and elsewhere a run later
  assert.equal(where(raw, 'site-c:new'), 'p_c', 'he never saw that ad: it is the rules\' to place');
  assert.deepEqual(res.held, []);
});

test('8. a row that goes against his answer is held and the rest of the batch is stored: the answer is 200 and lists it', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c']);
  await answer(env, pair, 'same');
  const res = await send(env, { run: run(5), properties: [home('p_c', { lat: 50.99662, price: 400000 })],
    listings: [ad('site-e:b', 'p_c', {}, { price: 447000 }), ad('site-f:x', 'p_c')],
    events: [{ property_id: 'p_c', listing_key: 'site-f:x', at: T0 + 5 * HOUR, kind: 'new', old: null, new: '463000' }] });
  assert.equal(res.json.ok, true);
  assert.deepEqual(res.held.map((h) => [h.kind, h.key, h.property_id, h.wanted, h.pair, h.his]), [['listing', 'site-e:b', 'p_a', 'p_c', pair, 'same']]);
  assert.match(res.held[0].reason, /same home/);
  assert.equal(where(raw, 'site-e:b'), 'p_a', 'the ad stays in the home his answer keeps it in');
  assert.equal(one(raw, `SELECT price FROM listings WHERE key = 'site-e:b'`).price, 447000, 'with the row\'s other facts');
  assert.equal(where(raw, 'site-f:x'), 'p_c', 'and every other row of the batch is stored');
  assert.equal(one(raw, `SELECT price FROM properties WHERE id = 'p_c'`).price, 400000);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM events WHERE listing_key = 'site-f:x'`), 1);
  // Both ads he named, placed together in another home, are not held: they stay together.
  const both = await send(env, { run: run(6), listings: [ad('site-e:b', 'p_c'), ad('site-a:a', 'p_c')] });
  assert.deepEqual(both.held, []);
  assert.deepEqual([where(raw, 'site-e:b'), where(raw, 'site-a:a')], ['p_c', 'p_c']);
  assert.deepEqual(broken(raw), []);
});

test('8. a merge of a home he acted on is held, not refused; the other merges of the batch are stored', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c', 'd'], []);
  await click(env, '/p/p_b/note', { body: 'the one I like', home: 'p_b' });
  const res = await send(env, { run: run(4), merges: [{ from: 'p_b', into: 'p_a', rule: 'address' }, { from: 'p_d', into: 'p_c', rule: 'address' }] });
  assert.deepEqual(res.held.map((h) => [h.kind, h.from, h.into, h.his]), [['merge', 'p_b', 'p_a', 'acted']]);
  assert.equal(into(raw, 'p_b'), null);
  assert.equal(into(raw, 'p_d'), 'p_c');
});

test('8. Health shows what a failed run said, so a refusal is visible to him', async () => {
  const { env } = testDb();
  const started = run(9).started;
  assert.equal((await post(env, '/api/run/start', { id: 'r_9', kind: 'mac', started })).status, 200);
  await send(env, { run: { id: 'r_9', kind: 'mac', started, status: 'failed', finished: started + 1000, summary: 'dedupe stopped: refused (HTTP 400): merge: p_x <b>is</b> itself merged into p_y' } });
  const health = main(await page(env, '/health'));
  assert.match(health, /Run from the Mac, .*failed/);
  assert.match(health, /dedupe stopped: refused \(HTTP 400\): merge: p_x &lt;b&gt;is&lt;\/b&gt; itself merged into p_y/);
});

// A pass whose batch the site refused goes on and ends "done". If Health showed only failed runs' words it
// would say "Run from the Mac... No source reported." A run that collected nothing (the Mac's dedupe
// and register passes) has nothing to show but its words, so they are shown, whatever it ended as.
test('8. Health shows what a run that collected nothing said, so merges a refused batch left unstored are seen', async () => {
  const { env } = testDb();
  const started = run(9).started;
  assert.equal((await post(env, '/api/run/start', { id: 'r_9', kind: 'mac', started })).status, 200);
  const said = 'identity 2: 1 rows were homes already stored (1 by address): p_a is p_b. 1 not stored: the site refused or could not store their batch';
  await send(env, { run: { id: 'r_9', kind: 'mac', started, status: 'done', finished: started + 1000, summary: said } });
  const health = main(await page(env, '/health'));
  assert.match(health, /Run from the Mac, /);
  assert.doesNotMatch(health, /Run from the Mac, [^<]*failed/, 'it ended as it ended');
  assert.ok(health.includes('1 not stored: the site refused or could not store their batch'), health);
  assert.doesNotMatch(health, /No source reported/, 'its words are what it reported');
});

// ---------------------------------------------------------------- 9. smaller

test('9. Same home and then Undo puts back the push row of the home that came back, and leaves none on the home that stayed', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw);
  raw.prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message) VALUES ('opportunity', 'p_b', 1, 1, 'Opportunity: B', 'm')`).run();
  const before = all(raw, `SELECT key, at, sent_at, title, message FROM pushes ORDER BY key`);
  await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' });      // A stays
  await answer(env, pair, 'same');
  assert.equal(into(raw, 'p_b'), 'p_a');
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.deepEqual(all(raw, `SELECT key, at, sent_at, title, message FROM pushes ORDER BY key`), before);
  // When both had one, each has its own again.
  const { env: e2, raw: r2 } = testDb();
  const p2 = await seed(e2, r2);
  for (const k of ['p_a', 'p_b']) r2.prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message) VALUES ('opportunity', ?, 1, 1, ?, 'm')`).run(k, `Opportunity: ${k}`);
  const both = all(r2, `SELECT key, at, sent_at, title, message FROM pushes ORDER BY key`);
  await answer(e2, p2, 'same');
  await answer(e2, p2, 'undo', { undoes: lastClick(r2) });
  assert.deepEqual(all(r2, `SELECT key, at, sent_at, title, message FROM pushes ORDER BY key`), both);
});

test('9. Undo of Not this home does not join again into a home that now holds an ad he called another home', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b', 'c', 'd'], [['b', 'd']]);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  const bd = pairId(raw, 'p_b', 'p_d');
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });   // B out of A
  const undoes = lastClick(raw);
  const ab = pairId(raw, 'p_a', 'p_b');
  await answer(env, bd, 'different');                                          // B and D: two homes
  await send(env, { run: run(5), merges: [{ from: 'p_d', into: 'p_a', rule: 'address' }] });   // the rules join D into A: B is not in A
  assert.equal(into(raw, 'p_d'), 'p_a');
  const res = await answer(env, ab, 'undo', { undoes, from: 'home', home: 'p_a' });
  assert.equal(res.status, 200);
  assert.equal(into(raw, 'p_b'), null, 'not joined again');
  assert.match(await res.text(), /You answered that two of these ads are two homes/);
  assert.equal(decided(raw, ab), 'different', 'his answer stands as it was');
  assert.deepEqual(broken(raw), []);
});

test('9. after Undo of his taking apart, the ad reads as joined by whoever joined it', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  const subs = async () => [...adsOf(main(await page(env, '/p/p_a')), 'p_a').matchAll(/<small>([^<]*)<\/small>/g)].map((m) => m[1]).join(' | ');
  const was = await subs();
  assert.match(was, /Joined by the rules/);
  await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  await answer(env, pairId(raw, 'p_a', 'p_b'), 'undo', { undoes: lastClick(raw), from: 'home', home: 'p_a' });
  assert.equal(await subs(), was, 'as it read before he took it out');
  assert.deepEqual(all(raw, `SELECT kind, who, rule FROM joins ORDER BY id`).map((j: any) => `${j.kind} ${j.who} ${j.rule ?? ''}`.trim()),
    ['join rule place and facts', 'apart him', 'join rule place and facts']);
  // A join he made himself reads as his after the same.
  const { env: e2, raw: r2 } = testDb();
  const pair = await seed(e2, r2);
  await answer(e2, pair, 'same');
  await click(e2, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  await answer(e2, pair, 'undo', { undoes: lastClick(r2), from: 'home', home: 'p_a' });
  assert.match(adsOf(main(await page(e2, '/p/p_a')), 'p_a'), /Joined by you/);
});

/** The database refuses his write as it does when another home took the address meanwhile. */
function addressTaken(env: Env) {
  const db = env.DB as any; const batch = db.batch.bind(db);
  db.batch = async (list: any[]) => { if (list.some((s) => /INSERT INTO actions/.test(s.sql))) throw new Error("D1_ERROR: UNIQUE constraint failed: index 'one_home_per_address'"); return batch(list); };
}

test('9. "held" and "changed" are said without script too: the redirect carries a code, and the page prints its fixed line', async () => {
  for (const live of [true, false]) {
    const { env, raw } = testDb();
    await seed(env, raw, ['a', 'b'], []);
    await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
    addressTaken(env);
    const r = await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' }, live);
    const html = live ? await r.text() : main(await page(env, r.headers.get('location')!.split('#')[0]!));
    assert.match(adsOf(html, 'p_a'), /Not taken apart\.<\/b> Another home holds the address/, live ? 'with script' : `without script, at ${r.headers.get('location')}`);
    assert.equal(into(raw, 'p_b'), 'p_a');
  }
  for (const live of [true, false]) {
    const { env, raw } = testDb();
    const pair = await seed(env, raw);
    addressTaken(env);
    const r = await answer(env, pair, 'same', {}, live);
    const html = live ? await r.text() : main(await page(env, r.headers.get('location')!.split('#')[0]!));
    assert.match(saidIn(html), /Not joined\. Another home holds this address/, live ? 'with script' : `without script, at ${r.headers.get('location')}`);
  }
  // "Changed", without script, from the pair's page and from a home's.
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b', 'c'], [['a', 'b']]);
  const r = await answer(env, pair, 'same', { ads_a: 'site-a:a', ads_b: 'site-c:zz' }, false);
  assert.equal(r.status, 303);
  assert.match(saidIn(main(await page(env, r.headers.get('location')!.split('#')[0]!))), /These ads changed while you answered/);
  await send(env, { run: run(3), merges: [{ from: 'p_c', into: 'p_a', rule: 'address' }] });
  const s = await click(env, '/p/p_a/separate', { listing: 'site-b:c', home: 'p_a', shown: 'site-b:c' }, false);
  assert.match(adsOf(main(await page(env, s.headers.get('location')!.split('#')[0]!)), 'p_a'), /These ads changed while you answered/);
  assert.equal(clicks(raw), 0);
  // Nothing from the address is echoed, a code that is not in the list says nothing, and an old address says nothing.
  const X = encodeURIComponent('"><script>alert(1)</script>');
  for (const path of [`/same/${pair}?said=${X}`, `/same/${pair}?said=changed&t=${X}`, `/same/${pair}?said=changed&t=1`, `/p/p_a?said=held_apart&t=1`, `/p/p_a?said=${X}&t=${X}`]) {
    const html = main(await page(env, path));
    assert.doesNotMatch(html, /<script>alert/);
    assert.equal(saidIn(html), '', path);
  }
});

test('9. Not sure, Same home, Undo: the pair is set aside again as it was, also when the kept home had borrowed the address', async () => {
  const { env, raw } = testDb();
  const pair = await seed(env, raw, ['a', 'b'], [['a', 'b']], { b: { street: 'Voorbeeldsesteenweg', number: '611', box: '0101' } });
  await click(env, '/p/p_a/note', { body: 'x', home: 'p_a' });
  await answer(env, pair, 'later');
  const was = one(raw, `SELECT later_at, later_facts FROM match_candidates WHERE id = ?`, pair);
  assert.equal(await waits(env), false);
  await answer(env, pair, 'same');
  assert.equal(one(raw, `SELECT address_key FROM properties WHERE id = 'p_a'`).address_key !== null, true, 'the kept home borrowed the address');
  await answer(env, pair, 'undo', { undoes: lastClick(raw) });
  assert.equal(into(raw, 'p_b'), null);
  assert.deepEqual(one(raw, `SELECT later_at, later_facts FROM match_candidates WHERE id = ?`, pair), was, 'set aside as he set it aside');
  assert.equal(await waits(env), false, 'and not brought back');
});

test('9. two Not this home taps at once: the second is answered with the present state, not with an error', async () => {
  const made = testDb();
  const { env, raw } = made;
  await seed(env, raw, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  // The other tab's tap lands after this one has read the home and before it reads what the join borrowed.
  let other: Response | null = null;
  made.between(/FROM joins j JOIN properties x/, async () => { other = await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' }); }, 2);
  const res = await click(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a', shown: 'site-a:a,site-e:b' });
  assert.ok(other, 'the other tab\'s tap ran in between');
  assert.equal((other as Response).status, 200);
  assert.equal(res.status, 200, await res.clone().text());
  assert.match(adsOf(await res.text(), 'p_a'), /Its own home again, just now/);
  assert.equal(clicks(raw), 1);
  assert.equal(n(raw, `SELECT COUNT(*) AS n FROM joins WHERE kind = 'apart'`), 1);
});
