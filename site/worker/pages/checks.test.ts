// Things to check on a home’s page, with the ad or photo behind each one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, get, INPUT, post, seedVerdicts, session, T0, testDb, verdict } from '../lib/testdb.ts';
import { checksOf } from '../lib/checks.ts';
import { OWNER_HUNT } from '../people.ts';

const PIC = (n: string) => `https://img.example/${n}.jpg`;
const STAIN = { where: [{ photo: 2, url: PIC('b') }], remark: 'A brown stain below the window.', check: 'Ask what caused it.' };
const GARAGE = { where: [{ ad: 1, listing: 'site-a:1', words: 'De garagebox (€ 28.000) is <b>verplicht</b> bij te kopen' }],
  remark: 'The garage is not in the price & must be bought.', check: 'Ask for the price of both together.' };
const LEASE = { where: [{ ad: 2, listing: 'site-b:2', words: 'verhuurd tot 31 mei 2029' }, { photo: 9, url: PIC('z') }], remark: 'An older ad has a lease.', check: 'Ask for the lease.' };

/** p_1 with an ad of three photos and an older one of two, judged `score` with `checks` in the judge's answer. */
async function judged(checks: unknown, score = 72, over: { photos?: string[]; raw?: unknown } = {}) {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', score >= 75 ? 'opportunity' : 'maybe', score, T0]]);
  const { raw } = made;
  raw.exec(`DELETE FROM listings WHERE property_id = 'p_1'`);
  const ad = raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, missed_runs, gone)
    VALUES (?, 'p_1', ?, ?, ?, ?, 'h', ?, 300000, ?, ?, ?, ?)`);
  const photos = over.photos ?? [PIC('a'), PIC('b'), PIC('c')];
  ad.run('site-a:1', 'site-a', '1', 'https://x.test/1', JSON.stringify({ photos, description: 'An ad.' }), 'r1', T0 - 2, T0, 0, 0);
  ad.run('site-b:2', 'site-b', '2', 'https://x.test/2', JSON.stringify({ photos: [PIC('y'), PIC('z')], description: 'Older.' }), 'r2', T0 - 1, T0, 3, 1);
  raw.prepare(`UPDATE verdicts SET raw = ?, tradeoffs = '["Small balcony"]', unknowns = '["Which way does it face?"]' WHERE property_id = 'p_1'`).run(JSON.stringify(over.raw ?? { score, checks }));
  const page = async (path = '/p/p_1') => (await browse(made.env, path, { headers: { cookie: await session(made.env) } })).text();
  return { ...made, page };
}

const block = (html: string) => /<h3>Things to check<\/h3><ul class="chk">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? null;

test('each entry says what it is, what to do, and where it is to be seen: words in quotation marks, a photo as a link into the viewer', async () => {
  const html = await (await judged([STAIN, GARAGE, LEASE])).page();
  const said = block(html)!;
  assert.equal(said.match(/<li>/g)!.length, 3);
  assert.match(said, /<p class="rk">A brown stain below the window\.<\/p><p>Ask what caused it\.<\/p>/);
  assert.match(said, /<a href="#ph-2" aria-label="Photo 2, full screen">[\s\S]*?<span>Photo 2<\/span><\/a>/);
  assert.match(said, /“De garagebox \(€ 28\.000\) is &lt;b&gt;verplicht&lt;\/b&gt; bij te kopen” <span>Site A<\/span>/, 'an ad\'s words are shown as text, never as markup');
  assert.match(said, /not in the price &amp; must be bought/);
  assert.match(said, /“verhuurd tot 31 mei 2029” <span>Site B, an ad since taken off<\/span>/);
  assert.match(said, /<a href="#ph-4" aria-label="Photo in another ad, full screen">/);
  assert.match(html, /<figure id="ph-4">[\s\S]*?<figcaption>From another ad of this home<\/figcaption>/, 'and the viewer has it, behind the photos of the page');
  assert.match(html, /All 3 photos/, 'which are as many as they were');
  assert.ok(html.indexOf('Things to check') > html.indexOf('Which way does it face?') && html.indexOf('Things to check') < html.indexOf('The numbers'), 'after the questions, before the numbers');
  assert.doesNotMatch(said, /Close/);
});

test('only on the page of a home of 65 points or more, and nothing where there is none', async () => {
  assert.ok(block(await (await judged([STAIN], 65)).page()));
  const below = await (await judged([LEASE], 64)).page();
  assert.equal(block(below), null);
  assert.doesNotMatch(below, /ph-4|another ad of this home/, 'nor the photo it points at');
  for (const none of [[], undefined, null, 'x', [null, 7, {}]]) {
    const html = await (await judged(none, 80)).page();
    assert.equal(block(html), null);
    assert.doesNotMatch(html, /Things to check/, 'no heading over nothing');
  }
});

test('the list of homes says nothing of them', async () => {
  const { page } = await judged([STAIN], 80);
  assert.doesNotMatch(await page('/?tier=all'), /Things to check|brown stain/);
});

test('a photo that no ad shows any more is told, and leads nowhere', async () => {
  const said = block(await (await judged([STAIN], 72, { photos: [PIC('a'), PIC('c')] })).page())!;
  assert.match(said, /<span class="lost">A photo that the ad no longer shows<\/span>/);
  assert.doesNotMatch(said, /<a |<img/);
});

test('what does not have the shape the run sends is not told, one entry at a time', () => {
  const good = { remark: 'A crack.', check: 'Ask.', where: [{ listing: 'site-a:1', words: 'een barst' }] };
  const bad = [null, 'x', { ...good, remark: '' }, { ...good, check: 7 }, { ...good, where: [] }, { ...good, where: 'x' }, { ...good, where: [{ photo: 2 }] }, { ...good, where: [{ url: 'http://img.example/a.jpg' }] },
    { ...good, where: [{ url: 'javascript:alert(1)' }] }, { ...good, where: [{ listing: 'site-a:1', words: 'een barst' }, { photo: 3 }] }];
  assert.deepEqual(checksOf(JSON.stringify({ checks: [bad[0], good, ...bad.slice(1, 3)] })), [good]);
  for (const b of bad) assert.deepEqual(checksOf({ checks: [b] }), [], JSON.stringify(b));
  assert.equal(checksOf({ checks: Array(9).fill(good) }).length, 5, 'five at most');
  for (const none of [null, '', 'no json', '[]', { checks: {} }, {}]) assert.deepEqual(checksOf(none), []);
});

test('the run gets the whole answer of an opportunity that waits for its final call, and of no other verdict', async () => {
  const { env } = testDb();
  const answer = { tier: 'maybe', score: 73, why: 'near the ring', checks: [STAIN] };
  const send = async (over: Record<string, unknown>, n: number) => {
    const res = await post(env, '/api/ingest', { run: { id: `r_${n}`, kind: 'normal', started: T0 + n, finished: T0 + n + 1 }, properties: [{ id: 'p_1', postcode: '2801', price: 495000, status: 'for_sale' }], inputs: [INPUT],
      verdicts: [verdict({ raw: answer, ...over })] });
    assert.equal(res.status, 200, await res.text());
    return ((await (await get(env, `/api/state?kind=home&id=p_1&hunt=${OWNER_HUNT}`)).json()) as any).verdict;
  };
  const waits = await send({ stage: 'assess', tier: 'opportunity', score: 75 }, 1);
  assert.deepEqual([waits.tier, waits.score, waits.raw], ['opportunity', 75, answer], 'as its judge wrote it, beside the tier and the score that stand');
  const done = await send({ stage: 'final', tier: 'opportunity', score: 76 }, 2);
  assert.deepEqual([done.stage, 'raw' in done], ['final', false], 'nothing waits any more');
  const other = await send({ stage: 'assess', tier: 'maybe', score: 60 }, 3);
  assert.equal('raw' in other, false);
});
