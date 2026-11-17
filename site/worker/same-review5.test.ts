// His answers on a joined home: which answer stands must not depend on which ad the site saw first,
// and what he says on the joined home itself speaks for all of it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, INPUT, ntfyInbox, post, session, testDb, verdict } from './lib/testdb.ts';

const inbox = ntfyInbox();
const T = Date.now() - 3_600_000;
const RUN = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T + n * 60_000, finished: T + n * 60_000 + 1000 });
const H = (id: string, number: string) => ({ id, postcode: '2801', street: 'Proefstraat', number, lat: 50.9965, lon: 4.4486, price: 400000, status: 'for_sale', type: 'apartment', bedrooms: 2, living_m2: 90 });
const ad = (key: string, pid: string) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id: pid, source, source_id, url: `https://www.${source}.test/${source_id}`, data: {}, hash: 'h', row_hash: 'r', price: 400000, status: 'for_sale', missed_runs: 0, gone: false };
};
const pause = () => new Promise((r) => setTimeout(r, 5));
let n = 0;
async function click(env: any, path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, tap: `rv5-${String(++n).padStart(8, '0')}` })) body.set(k, v);
  const r = await browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  await pause();   // his next act comes later on the site's clock
  return r;
}
async function ok(env: any, body: unknown) {
  const r = await post(env, '/api/ingest', body);
  assert.equal(r.status, 200, await r.clone().text());
  return r.json();
}
const page = async (env: any, id: string) => (await browse(env, `/p/${id}`, { headers: { cookie: await session(env) } })).text();
/** Is the home on his list on Today, the home screen? */
async function listed(env: any, id: string) {
  const html = await (await browse(env, '/', { headers: { cookie: await session(env) } })).text();
  const end = html.indexOf('aria-label="The home"');
  return new RegExp(`${id}(?![0-9a-z_])`).test(html.slice(html.indexOf('aria-label="Today"'), end > 0 ? end : undefined));
}
const finalFor = (env: any, run: number, home: string) => ok(env, { run: RUN(run), inputs: [INPUT], verdicts: [verdict({ property_id: home, stage: 'final', tier: 'opportunity', score: 88 })] });
const sameHome = async (env: any, raw: any) => {
  for (const r of raw.prepare(`SELECT id FROM match_candidates ORDER BY id`).all() as any[]) assert.equal((await click(env, `/same/${r.id}`, { answer: 'same' })).status, 200);
  const kept = raw.prepare(`SELECT id FROM properties WHERE merged_into IS NULL`).all().map((r: any) => r.id);
  assert.equal(kept.length, 1);
  return kept[0] as string;
};

/** Two ads of one flat, each a home of its own, `first` seen first; he does `onA` on A, then
 *  `onB` on B (an answer, 1 or -1, or a note), and they are one home by his Same home. */
async function scene(first: 'A' | 'B', onA: string, onB: string) {
  const { env, raw } = testDb();
  const [x, y] = first === 'A' ? [['p_a', '1', 'site-a:1'], ['p_b', '1A', 'site-e:2']] : [['p_b', '1A', 'site-e:2'], ['p_a', '1', 'site-a:1']];
  await ok(env, { run: RUN(1), properties: [H(x[0]!, x[1]!)], listings: [ad(x[2]!, x[0]!)], inputs: [INPUT], verdicts: [verdict({ property_id: x[0], tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H(y[0]!, y[1]!)], listings: [ad(y[2]!, y[0]!)], inputs: [INPUT], verdicts: [verdict({ property_id: y[0], tier: 'maybe' })] });
  const fin = await browse(env, '/taste/finish', { method: 'POST', redirect: 'manual', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
  assert.ok([200, 303].includes(fin.status));
  for (const [id, did] of [['p_a', onA], ['p_b', onB]] as const) {
    const r = did === 'note' ? await click(env, `/p/${id}/note`, { body: 'ask about the roof', home: id }) : await click(env, `/p/${id}/react`, { thumb: did, home: id });
    assert.equal(r.status, 200);
  }
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  return { env, raw, home: await sameHome(env, raw) };
}

test('1. Not for me on one ad, later Worth a visit on the other, Same home: the home is told and listed whichever ad the site saw first', async () => {
  for (const first of ['A', 'B'] as const) {
    const before = inbox.length;
    const { env, home } = await scene(first, '-1', '1');
    await finalFor(env, 4, home);
    assert.equal(inbox.length - before, 1, `${first} seen first: his later Worth a visit on the other ad stands, so the opportunity is pushed`);
    assert.equal(await listed(env, home), true, `${first} seen first: on his Opportunities`);
  }
});

test('1. a Yes on one ad joined into a home he never answered keeps it listed, whatever a later No on another ad', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1')], listings: [ad('site-a:1', 'p_a')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_a', tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H('p_b', '1A'), H('p_c', '1B')], listings: [ad('site-e:2', 'p_b'), ad('site-b:3', 'p_c')] });
  await browse(env, '/taste/finish', { method: 'POST', redirect: 'manual', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
  assert.equal((await click(env, '/p/p_a/note', { body: 'ask about the roof', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  assert.equal((await click(env, '/p/p_c/react', { thumb: '-1', home: 'p_c' })).status, 200);
  await ok(env, { run: RUN(3), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }, { a: 'p_a', b: 'p_c', reason: 'same building' }] });
  const home = await sameHome(env, raw);
  assert.equal(home, 'p_a');
  await finalFor(env, 4, home);
  assert.equal(await listed(env, home), true);
});

test('1. he takes back his Yes on the joined home: it has no answer, and an older No on an ad joined in does not hold it off his list', async () => {
  const { env, raw, home } = await scene('A', '1', '-1');
  assert.equal(home, 'p_a');
  await finalFor(env, 4, home);
  assert.equal(await listed(env, home), true, 'his Yes stands');
  const at = raw.prepare(`SELECT at FROM reactions WHERE property_id = 'p_a' AND undone_at IS NULL`).get()!.at;
  assert.equal((await click(env, '/p/p_a/react', { thumb: '0', home: 'p_a', was: String(at) })).status, 200);
  assert.equal(await listed(env, home), true, 'taken back on the joined home: no answer stands');
});

test('1. Worth a visit on an ad, joined in; then Not for me on the joined home: off his list and never pushed, also once a third ad is joined later', async () => {
  const before = inbox.length;
  const { env, raw, home } = await scene('A', 'note', '1');
  assert.equal(home, 'p_a', 'he did something on both: the ad seen first stays');
  assert.equal((await click(env, '/p/p_a/react', { thumb: '-1', home: 'p_a' })).status, 200);
  await finalFor(env, 4, home);
  assert.equal(inbox.length - before, 0, 'his No on the joined home speaks for the ad joined in');
  assert.equal(await listed(env, home), false);
  await ok(env, { run: RUN(5), properties: [H('p_c', '1C')], listings: [ad('site-b:3', 'p_c')] });
  await ok(env, { run: RUN(6), candidates: [{ a: 'p_a', b: 'p_c', reason: 'same building' }] });
  assert.equal((await click(env, `/same/${Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id)}`, { answer: 'same' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_c'`).get()!.merged_into, 'p_a');
  await finalFor(env, 7, home);
  assert.equal(inbox.length - before, 0, 'a third ad joined later brings back no older Yes');
  assert.equal(await listed(env, home), false);
});

test('1. the home\'s page says which ad\'s answer stands when it is not the one lit there', async () => {
  const yes = await scene('A', '-1', '1');
  assert.match(await page(yes.env, yes.home), /On the Site E ad you answered worth a visit: that answer stands for this home/);
  const no = await scene('A', 'note', '-1');
  assert.match(await page(no.env, no.home), /On the Site E ad you answered not for me: that answer stands for this home/);
  const own = await scene('A', '1', '-1');
  assert.doesNotMatch(await page(own.env, own.home), /you answered (worth a visit|not for me)[,:] (so|that answer)/, 'his answer on the home stands: nothing more to say');
});

test('1. joined in two steps: his Yes on an ad that came in with the home it was in still counts against a No he said on the other home before', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_c', '1')], listings: [ad('site-b:3', 'p_c')], inputs: [INPUT], verdicts: [verdict({ property_id: 'p_c', tier: 'maybe' })] });
  await ok(env, { run: RUN(2), properties: [H('p_a', '1A')], listings: [ad('site-a:1', 'p_a')] });
  await ok(env, { run: RUN(3), properties: [H('p_b', '1B')], listings: [ad('site-e:2', 'p_b')] });
  await browse(env, '/taste/finish', { method: 'POST', redirect: 'manual', headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin' } });
  assert.equal((await click(env, '/p/p_a/note', { body: 'ask about the roof', home: 'p_a' })).status, 200);
  assert.equal((await click(env, '/p/p_b/react', { thumb: '1', home: 'p_b' })).status, 200);
  await ok(env, { run: RUN(4), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  assert.equal((await click(env, `/same/${Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id)}`, { answer: 'same' })).status, 200);
  assert.equal(raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get()!.merged_into, 'p_a');
  assert.equal((await click(env, '/p/p_c/react', { thumb: '-1', home: 'p_c' })).status, 200);   // the other home, before it is one with them
  await ok(env, { run: RUN(5), candidates: [{ a: 'p_c', b: 'p_a', reason: 'same building' }] });
  assert.equal((await click(env, `/same/${Number(raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id)}`, { answer: 'same' })).status, 200);
  assert.deepEqual(raw.prepare(`SELECT id, merged_into FROM properties ORDER BY id`).all().map((r: any) => `${r.id}>${r.merged_into}`), ['p_a>p_c', 'p_b>p_c', 'p_c>null']);
  await finalFor(env, 6, 'p_c');
  assert.equal(await listed(env, 'p_c'), true, 'his Yes on the Site E ad stands beside the No he said on the home before they were one');
  assert.match(await page(env, 'p_c'), /On the Site E ad you answered worth a visit: that answer stands for this home/);
});

// ---------------------------------------------------------------- 2. a change of mind after a scroll, on a small phone

test('2. the hold after a redraw compares where controls are on screen, and holds nothing once the page has scrolled since', async () => {
  const { env, raw } = testDb();
  await ok(env, { run: RUN(1), properties: [H('p_a', '1'), H('p_b', '1A')], listings: [ad('site-a:1', 'p_a'), ad('site-e:2', 'p_b')] });
  await ok(env, { run: RUN(2), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same building' }] });
  const pair = Number(raw.prepare(`SELECT id FROM match_candidates`).get()!.id);
  const html = await (await browse(env, `/same/${pair}`, { headers: { cookie: await session(env) } })).text();
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;
  // A bar stuck to the bottom of a small phone stays put on screen while the page scrolls under
  // it: where it was on the page says nothing about what is under his thumb.
  assert.match(js, /function placed\(sec\)\{[^\n]*\{k:ctl\(x\.form,x\),x:q\.left,y:q\.top,w:q\.width,h:q\.height\}/, 'where each control stood, on screen');
  assert.doesNotMatch(js, /q\.left\+scrollX|q\.top\+scrollY/, 'not on the page');
  assert.match(js, /function stood\(r,f,b\)\{if\(scrollX!==r\.sx\|\|scrollY!==r\.sy\)return true;/, 'once he scrolled since the redraw, he taps what he sees');
  assert.match(js, /redrawn\[id\]\.sx=scrollX;redrawn\[id\]\.sy=scrollY;/, 'the scroll is read after the redraw\'s own');
  assert.doesNotThrow(() => new Function(js));
});
