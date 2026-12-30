// The Worker and the judge share the same price cases.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { opportunityText } from '../push-words.ts';
import { shareText } from '../previews.ts';
import { EXTRAS, extrasOf, payOf, splitWords, withWords, type Extra } from './price.ts';
import { browse, seedVerdicts, session, testDb } from './testdb.ts';

type Thing = Record<string, unknown>;
interface Case { name: string; ads: Array<{ box: number; on_top: Thing[] }>; counted: Extra[]; extra: number; must: number }
const CASES = JSON.parse(readFileSync(new URL('../../../tests/fixtures/on_top_cases.json', import.meta.url), 'utf8')) as Case[];
const row = (raw: DatabaseSync, id: string) => raw.prepare('SELECT price, extra, extra_must, extras FROM properties WHERE id = ?').get(id) as { price: number; extra: number; extra_must: number; extras: string | null };

/** Each ad can have a separate reading for its current description. */
function home(raw: DatabaseSync, id: string, ads: Array<{ sells: Thing[] | null; gone?: boolean; asked?: Thing[]; box?: number }>, price: number | null = 312000): void {
  raw.prepare(`INSERT OR REPLACE INTO properties (id, postcode, street, number, type, bedrooms, living_m2, price, status, first_seen, last_seen) VALUES (?, '2800', 'Voorbeeldstraat', ?, 'apartment', 2, 80, ?, 'for_sale', 1000, 1000)`).run(id, id.slice(2), price);
  ads.forEach((a, n) => {
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs) VALUES (?, ?, 'site-a', ?, 'https://x', ?, 'h', 'r', ?, 1, 1, ?, ?)`)
      .run(`site-a:${id}${n}`, id, `${id}${n}`, JSON.stringify({ description: 'Een flat.', on_top: a.sells }), a.box ?? price, a.gone ? 1 : 0, a.gone ? 3 : 0);
    if (a.asked) raw.prepare(`INSERT INTO ad_on_top (key, on_top, chars, edition, at) VALUES (?, ?, 9, 1, 1)`).run(`site-a:${id}${n}`, JSON.stringify(a.asked));
  });
}
const GARAGE = { what: 'place', kind: 'closed', price: 26000, must: true }, MAY = { ...GARAGE, price: 24000, must: false };

for (const c of CASES) test(`what counts: ${c.name}`, () => {
  const { raw } = testDb({ anywhere: true });
  const alone = Math.min(...c.ads.map((a) => a.box));
  home(raw, 'p_1', c.ads.map((a) => ({ sells: a.on_top, box: a.box })), alone);
  raw.prepare(EXTRAS('?1')).run('p_1');
  const h = row(raw, 'p_1');
  assert.deepEqual([h.extra, h.extra_must, extrasOf(h.extras)], [c.extra, c.must, c.counted]);
  assert.equal(payOf(h), alone + c.extra);
  const again = raw.prepare(EXTRAS('?1')).run('p_1');
  assert.equal(Number(again.changes), 0, 'worked out a second time it writes nothing');
});

test('a separate reading applies only to the current text of a live ad', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_asked', [{ sells: [MAY], asked: [GARAGE] }]);
  home(raw, 'p_nothing', [{ sells: [MAY], asked: [] }]);
  home(raw, 'p_rewritten', [{ sells: [MAY], asked: [GARAGE] }]);
  raw.prepare(`UPDATE listings SET data = json_set(data, '$.description', 'Een andere flat.') WHERE property_id = 'p_rewritten'`).run();
  home(raw, 'p_old', [{ sells: [], gone: false }, { sells: [GARAGE], gone: true }]);
  home(raw, 'p_broken', [{ sells: null }]);
  raw.prepare(`UPDATE listings SET data = '{"on_top": [{"what": "place", "price": "26000"}, {"what": "castle", "price": 5}, 7, null], "description": "x"}' WHERE property_id = 'p_broken'`).run();
  home(raw, 'p_same_length', [{ sells: [MAY], asked: [GARAGE] }]);
  raw.prepare(`UPDATE ad_on_top SET quote = 'garage' WHERE key = 'site-a:p_same_length0'`).run();
  const ids = ['p_asked', 'p_nothing', 'p_rewritten', 'p_old', 'p_broken', 'p_same_length'];
  raw.prepare(EXTRAS('SELECT value FROM json_each(?1)')).run(JSON.stringify(ids));
  assert.deepEqual(ids.map((id) => row(raw, id).extra), [26000, 0, 24000, 0, 0, 24000]);
  raw.prepare(`UPDATE listings SET missed_runs = 3, gone = 1 WHERE property_id = 'p_asked'`).run();
  raw.prepare(EXTRAS('?1')).run('p_asked');
  assert.equal(row(raw, 'p_asked').extra, 26000, 'a home whose ads are all gone keeps the price it had');
  raw.prepare(`UPDATE listings SET data = '{}' WHERE property_id = 'p_rewritten'`).run();
  raw.prepare(EXTRAS('?1')).run('p_rewritten');
  assert.deepEqual([row(raw, 'p_rewritten').extra, row(raw, 'p_rewritten').extras], [0, null], 'an ad that no longer sells one takes it out of the price');
});

test('in words: the parts of a price, in a row and in full, in a push and in what Share sends', () => {
  const must = { price: 312000, extra: 26000, extras: JSON.stringify([{ ...GARAGE, must: 1 }]) }, may = { price: 312000, extra: 24000, extras: JSON.stringify([{ ...MAY, must: 0 }]) };
  assert.equal(splitWords(must), '€ 312.000 + € 26.000 garage');
  assert.equal(splitWords(must, true), '€ 312.000 + € 26.000 garage, must be bought');
  assert.equal(splitWords(may), '€ 312.000 + € 24.000 garage, optional');
  const two = JSON.stringify([{ what: 'place', kind: 'unsaid', price: 18000, must: null }, { what: 'store', kind: null, price: 5000, must: 1 }]);
  assert.equal(splitWords({ price: 312000, extras: two }), '€ 312.000 + € 18.000 parking + € 5.000 cellar');
  assert.deepEqual([splitWords({ price: 312000, extras: null }), splitWords({ price: null, extras: two }), splitWords({ price: 312000, extras: '{broken' })], ['', '', '']);
  assert.deepEqual([withWords(two), withWords(null)], ['with the parking and the cellar', '']);
  assert.match(opportunityText({ hunt: 'h', id: 'p', postcode: '2800', price: 338000, extras: must.extras, bedrooms: 2, living_m2: 80, why: 'Light.' }).message, /^€ 338\.000 with the garage, 2 bedrooms, 80 m². Light\.$/);
  assert.match(shareText({ street: 'Voorbeeldstraat', number: '1', postcode: '2800', ...must }), / · € 338\.000$/);
  assert.deepEqual([payOf({ price: null, extra: 26000 }), payOf({ price: 312000 })], [null, 312000]);
});

test('lists sort by the total, show its parts and apply the maximum to compulsory purchases', async () => {
  const { env, raw } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_must', 'opportunity', 80, 1000], ['p_may', 'opportunity', 79, 1000], ['p_alone', 'opportunity', 78, 1000]]);
  raw.exec('DELETE FROM listings');
  home(raw, 'p_must', [{ sells: [GARAGE] }], 312000);
  home(raw, 'p_may', [{ sells: [MAY] }], 310000);
  home(raw, 'p_alone', [{ sells: null }], 320000);
  raw.prepare(EXTRAS('SELECT value FROM json_each(?1)')).run(JSON.stringify(['p_must', 'p_may', 'p_alone']));
  const cookie = await session(env);
  const get = async (path: string) => (await browse(env, path, { headers: { cookie } })).text();
  const ids = (html: string) => [...html.matchAll(/id="r-(p_[a-z]+)"/g)].map((m) => m[1]);
  const all = await get('/all?sort=price_asc');
  assert.deepEqual(ids(all), ['p_alone', 'p_may', 'p_must'], '320, then 334, then 338');
  const of = (id: string) => new RegExp(`id="r-${id}".*?</li>`, 's').exec(all)![0];
  assert.match(of('p_must'), /<span class="price">€ 338\.000<\/span>/);
  assert.match(of('p_must'), /<span class="pays">€ 312\.000 \+ € 26\.000 garage<\/span>/);
  assert.match(of('p_may'), /<span class="price">€ 334\.000<\/span>[\s\S]*€ 310\.000 \+ € 24\.000 garage, optional/);
  assert.ok(!of('p_alone').includes('pays'));
  assert.deepEqual(ids(await get('/all?max_price=325000')).sort(), ['p_alone', 'p_may'], 'only compulsory parking counts towards the maximum');
  assert.match(await get('/all?max_price=325000'), /Also shown, in case they match: 1 home that fits only without its optional garage\./);
  assert.doesNotMatch(await get('/all?max_price=340000'), /Also shown/);
  assert.deepEqual(ids(await get('/all?min_price=335000')), ['p_must']);
  const page = await get('/p/p_must');
  assert.match(page, /<span class="big">€ 338\.000<\/span><\/div><p class="sub1 pays">€ 312\.000 \+ € 26\.000 garage, must be bought<\/p>/);
  assert.match(page, /Price per m²<\/span><b>€ 3\.900<\/b>/, 'the home alone, over its 80 m²');
  assert.match(page, /<dt>Garage and parking<\/dt><dd[^>]*>A garage or a place inside, € 26\.000 of the price<\/dd>/, 'the total includes the garage');
  assert.ok(!/on top of the price|€ 26\.000 more/.test(page));
});

test('the row and page use the garage in the total even when the judge disagrees', async () => {
  const { env, raw } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_in', 'opportunity', 80, 1000], ['p_none', 'opportunity', 79, 1000], ['p_blank', 'opportunity', 78, 1000]]);
  raw.exec('DELETE FROM listings');
  for (const [id, facts] of [['p_in', { parking: 'included', parking_price: null, parking_kind: 'closed' }], ['p_none', { parking: 'extra', parking_price: 35000, parking_kind: 'closed' }]] as const) {
    home(raw, id, [{ sells: [MAY] }]);
    raw.prepare('UPDATE verdicts SET raw = ? WHERE property_id = ?').run(JSON.stringify({ facts: { ...facts, tenancy: 'unknown', let_until: null } }), id);
  }
  home(raw, 'p_blank', [{ sells: [MAY] }], null);
  raw.prepare(`UPDATE verdicts SET raw = ? WHERE property_id = 'p_blank'`).run(JSON.stringify({ facts: { parking: 'extra', parking_price: 24000, tenancy: 'unknown', let_until: null } }));
  raw.prepare(EXTRAS('SELECT value FROM json_each(?1)')).run(JSON.stringify(['p_in', 'p_none', 'p_blank']));
  const cookie = await session(env), get = async (path: string) => (await browse(env, path, { headers: { cookie } })).text(), all = await get('/all?parking=garage');
  const words = (id: string) => [...(new RegExp(`id="r-${id}".*?</li>`, 's').exec(all)?.[0] ?? '').matchAll(/<span class="(?:pays|catch|fw)">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual([words('p_in'), words('p_none')], [['€ 312.000 + € 24.000 garage, optional'], ['€ 312.000 + € 24.000 garage, optional']]);
  assert.deepEqual(words('p_blank').filter((w) => w!.includes('24.000')), ['Parking + € 24.000'], 'show the parking cost even without a home price');
  assert.match(await get('/p/p_in'), /€ 24\.000 of the price/);
});

test('one flat with two garage prices keeps the first garage on the list and at its address', async () => {
  const { env, raw } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'opportunity', 79, 1000]]);
  raw.exec('DELETE FROM listings');
  home(raw, 'p_a', [{ sells: [{ ...GARAGE, price: 20000 }] }], 300000);
  home(raw, 'p_b', [{ sells: [{ ...GARAGE, price: 30000 }] }], 300000);
  raw.exec(`UPDATE properties SET number = '7', address_key = '2800|voorbeeldstraat|7|' || substr(id, 3), address_slot = 0;
    INSERT INTO match_candidates (a, b, reason, at) VALUES ('p_a', 'p_b', 'same facts', 1)`);
  raw.prepare(EXTRAS('?1, ?2')).run('p_a', 'p_b');
  const cookie = await session(env);
  for (const path of ['/all?sort=price_asc', '/address/2800/voorbeeldstraat/7']) {
    const html = await (await browse(env, path, { headers: { cookie } })).text();
    assert.equal(html.match(/<span class="(?:price|big)">([^<]+)/)?.[1], '€ 320.000', path);
    assert.match(html, /€ 300\.000 \+ € 20\.000 garage/);
  }
});

test('two ads for one flat show one flat with its garage', async () => {
  const { env, raw } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_a', 'opportunity', 80, 1000], ['p_b', 'opportunity', 79, 1000]]);
  raw.exec('DELETE FROM listings');
  home(raw, 'p_a', [{ sells: [] }]);
  home(raw, 'p_b', [{ sells: [GARAGE] }]);
  raw.exec(`UPDATE properties SET street = 'Voorbeeldstraat', number = '7', address_key = '2800|voorbeeldstraat|7|' || substr(id, 3), address_slot = 0 WHERE id IN ('p_a', 'p_b')`);
  raw.exec(`INSERT INTO match_candidates (a, b, reason, at) VALUES ('p_a', 'p_b', 'same facts', 1)`);
  raw.prepare(EXTRAS('?1, ?2')).run('p_a', 'p_b');
  const cookie = await session(env), all = await (await browse(env, '/all', { headers: { cookie } })).text();
  assert.match(all, /<span class="fw">2 ads<\/span>/, 'the two ads share one row');
  assert.doesNotMatch(all, /2 flats/, 'a garage in one ad makes no second flat');
  assert.match(all, /<span class="price">€ 338\.000<\/span>[\s\S]*€ 312\.000 \+ € 26\.000 garage/, 'the row, whichever of the two it draws');
  const there = await (await browse(env, '/address/2800/voorbeeldstraat/7', { headers: { cookie } })).text();
  assert.match(there, /<span class="big">€ 338\.000<\/span>/, 'and the address, in its heading and in the flat');
  assert.match(there, /<div class="fh"><b>€ 338\.000<\/b>/);
});
