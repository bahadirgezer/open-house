// What to count on where a home's ads contradict themselves or each other, as the site says it (lib/counted.ts): the judge's own input, and nothing where it was told of nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countedOf, sentencesOf, textPrice } from './counted.ts';
import { browse, byHand, input, seedVerdicts, session, testDb } from './testdb.ts';

type Env = Parameters<typeof browse>[0];
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const HOME = { bedrooms: 1, living_m2: 81, epc_label: 'C', epc_kwh: null, build_year: null, price: 274000 };
const SETTLED = ['price: €274,000, in the price box. The text names €291,000.', 'energy label: C, in the text; Site A\'s form says A.', 'bedrooms: 1, in the text; Site A\'s form says 2.'];

/** One judged home, with an ad whose form says other things than its judge was told to count on. */
async function world(doc: unknown, ads: Array<{ data: Record<string, unknown>; gone?: boolean }>) {
  const { env } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000]]);
  const db = byHand(env), i = input(JSON.stringify(doc));
  await db.prepare('INSERT INTO inputs (hash, json, at) VALUES (?, ?, 1)').bind(i.hash, i.json).run();
  await db.prepare('UPDATE verdicts SET input_hash = ?').bind(i.hash).run();
  await db.prepare(`UPDATE properties SET bedrooms = 2, living_m2 = 97, price = 274000, postcode = '2800'`).run();
  await db.prepare('DELETE FROM listings').run();
  for (const [n, a] of ads.entries()) await db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs) VALUES (?, 'p_a', 'site-a', ?, 'https://x', ?, 'h', 'r', 274000, ?, 1000, ?, ?)`)
    .bind(`site-a:${n}`, String(n), JSON.stringify(a.data), n, a.gone ? 1 : 0, a.gone ? 3 : 0).run();
  return env;
}
const detail = (page: string, name: string) => new RegExp(`<dt>${name}</dt><dd[^>]*>([^<]*)</dd>`).exec(page)?.[1];

test('the page and the row say what the judge was told to count on, and why', async () => {
  const env = await world({ v: 2, home: HOME, settled: SETTLED }, [{ data: { bedrooms: 2, living_m2: 100, epc_label: 'A', epc_kwh: 11, build_year: 2026 } }]);
  const page = await html(env, '/p/p_a');
  assert.equal(detail(page, 'Bedrooms'), '1');
  assert.equal(detail(page, 'Living area'), '81 m²');
  assert.equal(detail(page, 'Built'), undefined, 'a year that is only the renovation\'s is not shown as the building\'s');
  assert.match(page, /<span>Energy<\/span><b>C<\/b>/, 'the letter that counts, and no number that does not go with it');
  assert.match(page, /1 bedroom, 81 m², EPC C/);
  assert.match(page, /€ 274\.000<span class="was">€ 291\.000 in the text<\/span>/, 'the price in the text');
  assert.match(page, /<h3>What counts where the ads differ<\/h3><ul class="told"><li>Price: € 274\.000, in the price box\. The text names € 291\.000.<\/li><li>Energy label: C, in the text; Site A&#39;s form says A\.<\/li>/);
  const row = /id="r-p_a".*?<\/li>/s.exec(await html(env, '/all'))![0];
  assert.match(row, /<span>1 bed<\/span><span>81 m²<\/span>/);
  assert.ok(!/>A<|>11</.test(row), 'nor in the row');
});

test('a home whose judge was told of nothing settled is shown as before, by an ad on its site first', async () => {
  const env = await world({ v: 2, home: { ...HOME, bedrooms: 9 } }, [{ data: { epc_label: 'E', epc_kwh: 450, build_year: 1950 }, gone: true }, { data: { epc_label: 'B', epc_kwh: 150, build_year: 1990 } }]);
  const page = await html(env, '/p/p_a');
  assert.equal(detail(page, 'Bedrooms'), '2');
  assert.equal(detail(page, 'Built'), '1990', 'the ad that was taken off its site came first, and speaks last');
  assert.match(page, /<span>Energy<\/span><b>B, 150 kWh\/m²<\/b>/);
  assert.ok(!page.includes('What counts where the ads differ'));
  assert.match(/id="r-p_a".*?<\/li>/s.exec(await html(env, '/all'))![0], />B<[\s\S]*150/);
});

test('an old ad speaks where the ones on their sites say nothing', async () => {
  const env = await world({ v: 2, home: HOME }, [{ data: { build_year: 1952 }, gone: true }, { data: {} }]);
  assert.equal(detail(await html(env, '/p/p_a'), 'Built'), '1952');
});

test('what is stored is read with care', () => {
  assert.equal(textPrice(countedOf(JSON.stringify({ home: HOME, settled: SETTLED }))), 291000);
  assert.deepEqual(sentencesOf(null), []);
  assert.deepEqual(sentencesOf({ home: {}, settled: ['old ads: use live ads first.', 'state: check the photos.', 'bedrooms: 2.'] }), ['Bedrooms: 2.']);
  for (const raw of [null, undefined, 3, 'x', '[]', '{}', '{"home":[],"settled":[]}', '{"home":{},"settled":"x"}']) assert.equal(countedOf(raw), null, String(raw));
  assert.deepEqual(countedOf('{"home":{},"settled":["a",3,null]}'), { home: {}, settled: ['a'] });
});
