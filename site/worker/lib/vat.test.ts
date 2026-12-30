import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { opportunityText } from '../push-words.ts';
import { shareText } from '../previews.ts';
import { EXTRAS, fullest, paidAt, payOf, placeIn, splitWords, withWords } from './price.ts';
import { vatOf } from './vat.ts';
import { browse, INPUT, post, seedVerdicts, session, T0, testDb, verdict } from './testdb.ts';

const TEXT = 'Nieuwbouwflat met terras. Verkoop onder btw.', GARAGE = { what: 'place', kind: 'closed', price: 26000, must: true };
type Answer = { vat?: string; rate?: number | null; lower?: number | null; part?: string; per_cent?: number | null; most?: number; quote?: string; chars?: number };
const ALL: Answer = { rate: 21, part: 'whole', per_cent: 21 }, OPEN: Answer = { part: 'unsaid', per_cent: 21, most: 1 };

function home(raw: DatabaseSync, id: string, ads: Array<{ vat: Answer | null; box?: number | null; gone?: boolean; sells?: object[] }>, price: number | null = 300000, m2: number | null = 80): void {
  raw.prepare(`INSERT OR REPLACE INTO properties (id, postcode, street, number, type, bedrooms, living_m2, price, status, first_seen, last_seen) VALUES (?, '2800', 'Voorbeeldstraat', ?, 'apartment', 2, ?, ?, 'for_sale', 1000, 1000)`).run(id, id.slice(2), m2, price);
  ads.forEach((a, n) => {
    const key = `site-a:${id}${n}`;
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs) VALUES (?, ?, 'site-a', ?, 'https://x', ?, 'h', 'r', ?, 1, 1, ?, ?)`)
      .run(key, id, `${id}${n}`, JSON.stringify({ description: TEXT, on_top: a.sells ?? [] }), a.box === undefined ? price : a.box, a.gone ? 1 : 0, a.gone ? 3 : 0);
    if (a.vat) raw.prepare(`INSERT INTO ad_vat (key, vat, rate, lower, part, per_cent, most, quote, chars, edition, said_by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'question', 1)`)
      .run(key, a.vat.vat ?? 'on_top', a.vat.rate ?? null, a.vat.lower ?? null, a.vat.part ?? 'unsaid', a.vat.per_cent ?? null, a.vat.most ?? 0, a.vat.quote ?? 'Verkoop onder btw', a.vat.chars ?? TEXT.length);
  });
}
const count = (raw: DatabaseSync, ...ids: string[]) => Number(raw.prepare(EXTRAS('SELECT value FROM json_each(?1)')).run(JSON.stringify(ids)).changes);
/** What the last run said of the buyer. */
const only = (raw: DatabaseSync, yes: boolean) => raw.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('only_home', ?)").run(String(yes));
const row = (raw: DatabaseSync, id: string) => raw.prepare('SELECT price, extra, extra_must, extras FROM properties WHERE id = ?').get(id) as { price: number | null; extra: number; extra_must: number; extras: string | null };

const CASES: Array<[name: string, ads: Parameters<typeof home>[2], words: string]> = [
  ['the full rate on the whole price', [{ vat: ALL }], '€ 300.000 + € 63.000 VAT (21%)'],
  ['the building’s share alone', [{ vat: { rate: 21, part: 'building', per_cent: 16.8 } }], '€ 300.000 + € 50.400 VAT (21% on the building)'],
  ['the rate is said and the building’s share is not', [{ vat: { rate: 21, part: 'building', per_cent: 21, most: 1 } }], '€ 300.000 + at most € 63.000 VAT (21% on the building)'],
  ['no rate is said', [{ vat: OPEN }], '€ 300.000 + at most € 63.000 VAT (rate not said)'],
  ['a lower rate for some', [{ vat: { ...ALL, lower: 6 } }], '€ 300.000 + € 63.000 VAT (21%, 6% for some buyers)'],
  ['a care home', [{ vat: { rate: 12, part: 'whole', per_cent: 12 } }], '€ 300.000 + € 36.000 VAT (12%)'],
  ['a bare 6% depends on the buyer', [{ vat: { rate: 6, part: 'unsaid', per_cent: 6, most: 1 } }], '€ 300.000 + at most € 18.000 VAT (6%, under conditions)'],
  ['a lower rate and nothing else is no sum', [{ vat: { vat: 'unsaid', lower: 6 } }], 'VAT may come on top, 6% for some buyers'],
  ['no VAT is due, or the ad names that of a fee', [{ vat: { vat: 'none' } }, { vat: { vat: 'unsaid' } }], ''],
  ['the price holds it', [{ vat: { vat: 'in_price', rate: 21 } }], ''],
  ['nobody was asked', [{ vat: null }], ''],
  ['one ad says that its price holds it, whatever the other says of the same price', [{ vat: ALL }, { vat: { vat: 'in_price' } }], ''],
  ['one site gives the price with VAT, the other the lower one without', [{ vat: ALL }, { vat: { vat: 'in_price' }, box: 363000 }], '€ 300.000 + € 63.000 VAT (21%)'],
  ['two ads: the VAT itself goes before the most it can be', [{ vat: OPEN }, { vat: { rate: 21, part: 'building', per_cent: 16.8 } }], '€ 300.000 + € 50.400 VAT (21% on the building)'],
  ['two ads: a low rate in one is for some, where the other says VAT and no rate', [{ vat: { rate: 6, part: 'whole', per_cent: 6 } }, { vat: OPEN }], '€ 300.000 + at most € 63.000 VAT (rate not said, 6% for some buyers)'],
  ['two ads: only one speaks of it', [{ vat: null }, { vat: ALL }], '€ 300.000 + € 63.000 VAT (21%)'],
  ['an ad that was taken off says nothing', [{ vat: null }, { vat: ALL, gone: true }], ''],
  ['its text is another by now, and still says so', [{ vat: { ...ALL, chars: 7 } }], '€ 300.000 + € 63.000 VAT (21%)'],
  ['the words it rests on are gone', [{ vat: { ...ALL, quote: 'Verkoop onder BTW' } }], ''],
  ['with a garage that must be bought', [{ vat: ALL, sells: [GARAGE] }], '€ 300.000 + € 26.000 garage, must be bought + € 63.000 VAT (21%)'],
];
for (const [name, ads, words] of CASES) test(`in the price: ${name}`, () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_1', ads);
  count(raw, 'p_1');
  const h = row(raw, 'p_1'), sum = [...words.matchAll(/\+ (?:at most )?€ ([\d.]+)/g)].reduce((n, m) => n + Number(m[1]!.replace('.', '')), 0);
  assert.equal(splitWords(h, true), words);
  assert.deepEqual([h.extra, h.extra_must], [sum, sum], 'it must be paid: "up to" counts it too');
  assert.equal(payOf(h), 300000 + sum);
  assert.equal(count(raw, 'p_1'), 0, 'worked out a second time it writes nothing');
});

// This will be the buyer's only home: the 6% that an ad offers to some is theirs, up to 175 m².
const SIX: Array<[name: string, ads: Parameters<typeof home>[2], words: string, m2?: number | null]> = [
  ['on the whole price', [{ vat: { ...ALL, lower: 6 } }], '€ 300.000 + € 18.000 VAT (6%, as your only home)'],
  ['on the building’s share alone', [{ vat: { rate: 21, lower: 6, part: 'building', per_cent: 16.8 } }], '€ 300.000 + € 14.400 VAT (6% on the building, as your only home)'],
  ['its part is open', [{ vat: { rate: 21, lower: 6, part: 'building', per_cent: 21, most: 1 } }], '€ 300.000 + at most € 18.000 VAT (6% on the building, as your only home)'],
  ['no full rate is said, but its part is', [{ vat: { lower: 6, part: 'whole', per_cent: 21, most: 1 } }], '€ 300.000 + € 18.000 VAT (6%, as your only home)'],
  ['no full rate is said, but the building’s share is', [{ vat: { lower: 6, part: 'building', per_cent: 16.8, most: 1 } }], '€ 300.000 + € 14.400 VAT (6% on the building, as your only home)'],
  ['neither the full rate nor the part is said', [{ vat: { ...OPEN, lower: 6 } }], '€ 300.000 + at most € 18.000 VAT (6%, as your only home)'],
  ['the ad names 6% for everybody', [{ vat: { rate: 6, part: 'whole', per_cent: 6 } }], '€ 300.000 + € 18.000 VAT (6%, as your only home)'],
  ['one of two ads offers it', [{ vat: { rate: 6, part: 'whole', per_cent: 6 } }, { vat: OPEN }], '€ 300.000 + at most € 18.000 VAT (6%, as your only home)'],
  ['a lower rate and nothing else is still no sum', [{ vat: { vat: 'unsaid', lower: 6 } }], 'VAT may come on top, 6% as your only home'],
  ['no ad offers it', [{ vat: ALL }], '€ 300.000 + € 63.000 VAT (21%)'],
  ['12% is for others', [{ vat: { ...ALL, lower: 12 } }], '€ 300.000 + € 63.000 VAT (21%, 12% for some buyers)'],
  ['exactly 175 m²', [{ vat: { ...ALL, lower: 6 } }], '€ 300.000 + € 18.000 VAT (6%, as your only home)', 175],
  ['above 175 m²', [{ vat: { ...ALL, lower: 6 } }], '€ 300.000 + € 63.000 VAT (21%, 6% for some buyers)', 176],
  ['above 175 m² an ad’s bare 6% stays its own word', [{ vat: { rate: 6, part: 'whole', per_cent: 6 } }], '€ 300.000 + € 18.000 VAT (6%, under conditions)', 176],
  ['its size isn’t known', [{ vat: { ...ALL, lower: 6 } }], '€ 300.000 + € 18.000 VAT (6%, as your only home)', null],
  ['the price holds the VAT', [{ vat: { vat: 'in_price', rate: 21, lower: 6 } }], ''],
];
for (const [name, ads, words, m2] of SIX) test(`an only home at 6%: ${name}`, () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_1', ads, 300000, m2 === undefined ? 80 : m2);
  only(raw, true);
  count(raw, 'p_1');
  const h = row(raw, 'p_1'), sum = [...words.matchAll(/\+ (?:at most )?€ ([\d.]+)/g)].reduce((n, m) => n + Number(m[1]!.replace('.', '')), 0);
  assert.equal(splitWords(h, true), words);
  assert.deepEqual([h.extra, h.extra_must], [sum, sum]);
  assert.equal(count(raw, 'p_1'), 0, 'worked out a second time it writes nothing');
  only(raw, false);
  count(raw, 'p_1');
  assert.doesNotMatch(String(row(raw, 'p_1').extras), /own/, 'without the setting the full rate counts again');
});

test('a run says whether this will be the only home, and every stored price follows once', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_1', [{ vat: { ...ALL, lower: 6 } }]);
  home(raw, 'p_gone', [{ vat: { ...ALL, lower: 6 }, gone: true }]);
  count(raw, 'p_1', 'p_gone');
  const version = () => (raw.prepare('SELECT data FROM data_version').get() as { data: number }).data;
  let n = 0;
  const start = async (said: object) => {
    const before = version(), id = `r_${++n}`;
    const answer = await post(env, '/api/run/start', { id, kind: 'normal', started: Date.now(), ...said });
    const moved = version() - before;
    raw.prepare("UPDATE runs SET status = 'done', lease_until = NULL WHERE id = ?").run(id);          // a run that ends moves the counter too
    return [answer.status, payOf(row(raw, 'p_1')), moved];
  };
  assert.deepEqual(await start({ only_home: false }), [200, 363000, 0]);
  assert.deepEqual(await start({ only_home: true }), [200, 318000, 1]);
  assert.deepEqual(await start({ only_home: true }), [200, 318000, 0], 'the same again changes nothing');
  assert.deepEqual(await start({}), [200, 318000, 0], 'a run of before that says nothing of it');
  assert.deepEqual(await start({ only_home: 'yes' }), [400, 318000, 0]);
  const again = await post(env, '/api/run/start', { id: 'r_renews', kind: 'normal', started: Date.now(), only_home: true });
  assert.equal((await again.json() as { only_home: boolean }).only_home, true, 'the site says by which it counts');
  const renewed = await post(env, '/api/run/start', { id: 'r_renews', kind: 'normal', started: Date.now(), only_home: false });
  assert.deepEqual([(await renewed.json() as { only_home: boolean }).only_home, payOf(row(raw, 'p_1'))], [true, 318000], 'a run that renews its lease changes nothing: its homes are judged by what it said first');
  raw.prepare("UPDATE runs SET status = 'done', lease_until = NULL WHERE id = 'r_renews'").run();
  assert.deepEqual(await start({ only_home: false }), [200, 363000, 1]);
});

test('any live ad that says more than 175 m² takes the lower rate away, though the home’s own size is not known yet', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_1', [{ vat: { ...ALL, lower: 6 } }, { vat: null }, { vat: null, gone: true }], 300000, null);
  only(raw, true);
  const says = (ad: number, m2: number | string) => {
    raw.prepare("UPDATE listings SET data = json_set(data, '$.living_m2', ?) WHERE key = ?").run(m2, `site-a:p_1${ad}`);
    count(raw, 'p_1');
    return payOf(row(raw, 'p_1'));
  };
  assert.equal(says(0, '90'), 318000);
  assert.equal(says(2, 190), 318000, 'an ad that is gone says nothing any more');
  assert.equal(says(1, 190), 363000, 'the other ad speaks of no VAT, and its size counts');
});

test('current and previous asking prices each have their own VAT amount', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_1', [{ vat: { rate: 21, part: 'building', per_cent: 16.8 }, sells: [GARAGE] }]);
  count(raw, 'p_1');
  raw.exec(`UPDATE properties SET price = 280000 WHERE id = 'p_1'; UPDATE listings SET price = 280000`);
  count(raw, 'p_1');
  const h = row(raw, 'p_1');
  assert.equal(payOf(h), 280000 + 26000 + 47040);
  assert.equal(paidAt(h, 300000), 300000 + 26000 + 50400);
  assert.deepEqual([paidAt({ price: 312000, extra: 26000, extras: null }, 320000), paidAt({ price: 312000 }, 320000)], [346000, 320000]);
  home(raw, 'p_none', [{ vat: ALL, box: null }], null);
  count(raw, 'p_none');
  assert.deepEqual({ ...row(raw, 'p_none') }, { price: null, extra: 0, extra_must: 0, extras: null }, 'no price, no sum');
});

test('without VAT the sums and the stored bytes stay the same with no garage, a required one or an optional one', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_none', [{ vat: null }]);
  home(raw, 'p_must', [{ vat: null, sells: [GARAGE] }]);
  home(raw, 'p_may', [{ vat: null, sells: [{ ...GARAGE, must: false }] }]);
  count(raw, 'p_none', 'p_must', 'p_may');
  assert.deepEqual({ ...row(raw, 'p_none') }, { price: 300000, extra: 0, extra_must: 0, extras: null });
  assert.deepEqual({ ...row(raw, 'p_must') }, { price: 300000, extra: 26000, extra_must: 26000, extras: '[{"what":"place","kind":"closed","price":26000,"must":1}]' });
  assert.deepEqual({ ...row(raw, 'p_may') }, { price: 300000, extra: 26000, extra_must: 0, extras: '[{"what":"place","kind":"closed","price":26000,"must":0}]' });
});

test('the garage comes before the cellar in words', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_1', [{ vat: null, sells: [GARAGE, { what: 'store', kind: null, price: 5000, must: true }] }]);
  count(raw, 'p_1');
  const h = row(raw, 'p_1');
  assert.deepEqual([...h.extras!.matchAll(/\{[^}]*\}/g)].map((m) => m[0]).sort(), ['{"what":"place","kind":"closed","price":26000,"must":1}', '{"what":"store","kind":null,"price":5000,"must":1}']);
  assert.equal(splitWords(h, true), '€ 300.000 + € 26.000 garage, must be bought + € 5.000 cellar, must be bought');
});

test('clearing the VAT table removes only VAT, even after the last ad has gone', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_vat', [{ vat: ALL }]);
  home(raw, 'p_note', [{ vat: { vat: 'unsaid', lower: 6 } }]);
  home(raw, 'p_extra', [{ vat: { rate: 6, part: 'whole', per_cent: 6 }, sells: [{ ...GARAGE, must: false }, { what: 'store', price: 5000, must: true }] }]);
  home(raw, 'p_old', [{ vat: null, sells: [GARAGE] }]);
  home(raw, 'p_live', [{ vat: ALL, sells: [GARAGE] }]);
  const all = () => raw.prepare(EXTRAS('SELECT id FROM properties')).run().changes;
  const sums = () => raw.prepare('SELECT id, extra, extra_must, extras FROM properties ORDER BY id').all();
  raw.exec('CREATE TEMP TABLE saved AS SELECT * FROM ad_vat; DELETE FROM ad_vat');
  all();
  const before = sums();
  raw.exec('INSERT INTO ad_vat SELECT * FROM saved');
  all();
  assert.equal(payOf(row(raw, 'p_vat')), 363000);
  assert.equal(payOf(row(raw, 'p_extra')), 349000);
  raw.exec("UPDATE listings SET gone = 1, missed_runs = 3 WHERE property_id <> 'p_live'");
  assert.equal(all(), 0, 'a home off its sites keeps its last price');
  raw.exec('DELETE FROM ad_vat');
  all();
  assert.deepEqual(sums(), before);
  assert.equal(all(), 0);
});

test('VAT and parking in list rows, notifications and shared prices', () => {
  const vat = (more: object) => ({ what: 'vat', price: 63000, most: 0, rate: 21, lower: null, part: 'whole', ...more }), of = (...parts: object[]) => ({ price: 300000, extra: 63000, extras: JSON.stringify(parts) });
  assert.equal(splitWords(of(vat({}))), '€ 300.000 + € 63.000 VAT');
  assert.equal(splitWords(of(vat({ most: 1, lower: 6 }))), '€ 300.000 + at most € 63.000 VAT');
  assert.equal(splitWords(of(vat({ rate: 6, price: 18000 }))), '€ 300.000 + € 18.000 VAT');
  const note = vat({ price: null, rate: null, lower: 6 }), garage = { ...GARAGE, must: 1 };
  assert.equal(splitWords(of(note)), 'VAT may come on top');
  assert.equal(splitWords(of(garage, note)), '€ 300.000 + € 26.000 garage. VAT may come on top');
  assert.deepEqual([withWords(of(vat({})).extras), withWords(of(garage, vat({ most: 1 })).extras), withWords(of(vat({ most: 1, rate: 6 })).extras), withWords(of(note).extras), withWords(of(garage, note).extras)],
    ['with VAT', 'with the garage and at most 21% VAT', 'with at most 6% VAT', '(VAT may come on top)', 'with the garage (VAT may come on top)']);
  assert.match(opportunityText({ hunt: 'h', id: 'p', postcode: '2800', price: 363000, extras: of(vat({ most: 1, rate: null })).extras, bedrooms: 2, living_m2: 80, why: 'Light.' }).message, /^€ 363\.000 with at most 21% VAT, 2 bedrooms, 80 m². Light\.$/);
  assert.match(shareText({ street: 'Voorbeeldstraat', number: '1', postcode: '2800', ...of(vat({})) }), / · € 363\.000$/);
  assert.deepEqual([placeIn(of(vat({}))), placeIn(of(garage, vat({})))?.price], [undefined, 26000]);
  for (const broken of ['[{"what":"vat"}]', '[{"what":"vat","price":"63000"}]', '[{"what":"vat","price":-1}]', '[7,null]', '{broken', null]) assert.equal(vatOf(broken), null, String(broken));
  assert.equal(fullest([{ extras: null }, of(note), of(garage), of(vat({}))]).extras, of(vat({})).extras);
  const flat = { price: 312000, extra: 0, extras: of(note).extras };
  assert.equal(payOf(fullest([flat, { ...flat, extra: 26000, extras: of(garage).extras }])), 338000);
  assert.equal(fullest([{ extras: null }, of(note)]).extras, of(note).extras);
});

test('lists and the home’s page show the total and its breakdown', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const ids = ['p_whole', 'p_most', 'p_note', 'p_old'];
  await seedVerdicts(env, ids.map((id, n) => [id, 'opportunity', 80 - n, 1000]));
  raw.exec('DELETE FROM listings');
  home(raw, 'p_whole', [{ vat: ALL }]);
  home(raw, 'p_most', [{ vat: { ...OPEN, lower: 6 } }], 290000);
  home(raw, 'p_note', [{ vat: { vat: 'unsaid', lower: 6 } }], 340000);
  home(raw, 'p_old', [{ vat: null }], 355000);
  count(raw, ...ids);
  const cookie = await session(env), get = async (path: string) => (await browse(env, path, { headers: { cookie } })).text();
  const listed = (html: string) => [...html.matchAll(/id="r-(p_[a-z]+)"/g)].map((m) => m[1]);
  const all = await get('/all?sort=price_asc'), of = (id: string) => new RegExp(`id="r-${id}".*?</li>`, 's').exec(all)![0];
  assert.deepEqual(listed(all), ['p_note', 'p_most', 'p_old', 'p_whole'], '340, then 350.9, 355 and 363');
  assert.match(of('p_whole'), /<span class="price">€ 363\.000<\/span>[\s\S]*<span class="pays">€ 300\.000 \+ € 63\.000 VAT<\/span>/);
  assert.match(of('p_most'), /<span class="price">€ 350\.900<\/span>[\s\S]*<span class="pays">€ 290\.000 \+ at most € 60\.900 VAT<\/span>/);
  assert.match(of('p_note'), /<span class="price">€ 340\.000<\/span>[\s\S]*<span class="pays">VAT may come on top<\/span>/);
  assert.ok(!of('p_old').includes('pays'));
  const under = await get('/all?max_price=352000');
  assert.deepEqual(listed(under).sort(), ['p_most', 'p_note'], '"up to" counts it, for it must be paid');
  assert.doesNotMatch(under, /fits only without/);
  assert.deepEqual(listed(await get('/all?min_price=360000')), ['p_whole']);
  const page = await get('/p/p_most');
  assert.match(page, /<span class="big">€ 350\.900<\/span><\/div><p class="sub1 pays">€ 290\.000 \+ at most € 60\.900 VAT \(rate not said, 6% for some buyers\)<\/p>/);
  assert.match(page, /Price per m²<\/span><b>€ 3\.625<\/b>/, 'the box alone, over its 80 m²');
  assert.match(await get('/p/p_note'), /<span class="big">€ 340\.000<\/span><\/div><p class="sub1 pays">VAT may come on top, 6% for some buyers<\/p>/);
});

test('the home’s page labels the amount given to the judge as before VAT', async () => {
  const { env, raw } = testDb({ anywhere: true });
  await seedVerdicts(env, [['p_1', 'opportunity', 80, 1000]]);
  raw.exec('DELETE FROM listings');
  home(raw, 'p_1', [{ vat: ALL, sells: [GARAGE] }]);
  count(raw, 'p_1');
  raw.prepare(`INSERT OR REPLACE INTO inputs (hash, json, at) SELECT input_hash, ?, 1 FROM verdicts WHERE property_id = 'p_1'`)
    .run(JSON.stringify({ home: { price: 326000 }, settled: ['price: €326,000 to pay. The home is €300,000, in one ad. With it must be bought: the garage, €26,000.'] }));
  const cookie = await session(env), page = await (await browse(env, '/p/p_1', { headers: { cookie } })).text();
  assert.match(page, /<span class="big">€ 389\.000<\/span>/);
  assert.match(page, /<li>Price: € 326\.000 before VAT\. The home is € 300\.000/);
});

// ---------------------------------------------------------------- what a judge says of it

const RUN = { id: 'r_1', kind: 'normal', started: T0, finished: T0 + 1 };
const SAID = { listing: 'site-a:1', vat: 'on_top', rate: 21, lower: null, part: 'whole', per_cent: 21, most: false, quote: 'Verkoop onder btw', chars: TEXT.length, edition: 1, box: 300000 };
const LISTING = { key: 'site-a:1', property_id: 'p_1', source: 'site-a', source_id: '1', url: 'https://site-a.example/1', price: 300000, status: 'for_sale', data: { description: TEXT } };
const answer = (vat: unknown) => ({ tier: 'maybe', score: 60, why: 'near the ring', tradeoffs: [], unknowns: [], red_flags: [], energy: null, standout: 'New', facts: { parking: 'unknown', parking_price: null, parking_kind: null, tenancy: 'unknown', let_until: null, vat } });
const send = async (env: any, vat: unknown, more: Record<string, unknown> = {}, run = RUN) => {
  const res = await post(env, '/api/ingest', { run, inputs: [INPUT], verdicts: [verdict({ stage: 'assess', tier: 'maybe', score: 60, raw: answer(vat) })], ...more });
  assert.equal(res.status, 200, await res.text());
};
const FIRST = { properties: [{ id: 'p_1', postcode: '2801', price: 300000, status: 'for_sale' }], listings: [LISTING] };

test('a rise over 5% can put VAT in the box and a fall over 5% can take it out again on the same words', async () => {
  const { env, raw } = testDb();
  const quote = '€363,000 including VAT', said = { ...SAID, quote, chars: quote.length };
  await send(env, said, { ...FIRST, listings: [{ ...LISTING, data: { description: quote } }] });
  for (const [price, pay] of [[280000, 338800], [315000, 381150], [315001, 315001], [363000, 363000]]) {
    raw.prepare('UPDATE properties SET price = ?').run(price);
    raw.prepare('UPDATE listings SET price = ?').run(price);
    count(raw, 'p_1');
    assert.equal(payOf(row(raw, 'p_1')), pay, String(price));
  }
  await send(env, { ...said, vat: 'in_price', per_cent: null, box: 363000 }, {}, { ...RUN, id: 'r_2', started: T0 + 10, finished: T0 + 11 });
  assert.deepEqual({ ...raw.prepare('SELECT vat, box FROM ad_vat').get() }, { vat: 'in_price', box: 363000 });
  assert.equal(payOf(row(raw, 'p_1')), 363000);
  raw.exec('UPDATE properties SET price = 300000; UPDATE listings SET price = 300000');
  await send(env, said, {}, { ...RUN, id: 'r_3', started: T0 + 20, finished: T0 + 21 });
  assert.deepEqual({ ...raw.prepare('SELECT vat, box FROM ad_vat').get() }, { vat: 'on_top', box: 300000 });
  assert.equal(payOf(row(raw, 'p_1')), 363000);
});

test('a price that held VAT stops overriding another ad only below 95% of its old box', () => {
  const { raw } = testDb({ anywhere: true });
  home(raw, 'p_1', [{ vat: ALL }, { vat: { vat: 'in_price' } }]);
  raw.exec("UPDATE ad_vat SET box = 300000 WHERE vat = 'in_price'");
  for (const price of [285000, 284999]) {
    raw.prepare("UPDATE listings SET price = ? WHERE key = 'site-a:p_11'").run(price);
    count(raw, 'p_1');
    assert.equal(row(raw, 'p_1').extra, price === 285000 ? 0 : 63000);
  }
});

test('saving a verdict stores VAT with the ad and updates the total', async () => {
  const { env, raw } = testDb();
  await send(env, SAID, FIRST);
  assert.deepEqual({ ...row(raw, 'p_1') }, { price: 300000, extra: 63000, extra_must: 63000, extras: '[{"what":"vat","price":63000,"most":0,"rate":21,"lower":null,"part":"whole"}]' });
  const kept = raw.prepare('SELECT key, vat, per_cent, quote, said_by FROM ad_vat').all().map((r) => ({ ...r }));
  assert.deepEqual(kept, [{ key: 'site-a:1', vat: 'on_top', per_cent: 21, quote: 'Verkoop onder btw', said_by: (raw.prepare('SELECT id FROM verdicts').get() as any).id }]);
  await send(env, { ...SAID, per_cent: 16.8, part: 'building' }, {}, { ...RUN, id: 'r_2', started: T0 + 10, finished: T0 + 11 });
  assert.deepEqual([row(raw, 'p_1').extra, raw.prepare('SELECT COUNT(*) AS n FROM verdicts').get()!.n], [63000, 2]);
  // The quote still matches after an edit. A new reading can now replace the first.
  const text = `${TEXT} De btw op het constructieaandeel van 80%.`, third = { ...RUN, id: 'r_3', started: T0 + 20, finished: T0 + 21 };
  assert.equal((await post(env, '/api/ingest', { run: third, listings: [{ ...LISTING, data: { description: text } }] })).status, 200);
  assert.equal(row(raw, 'p_1').extra, 63000);
  await send(env, { ...SAID, per_cent: 16.8, part: 'building', chars: text.length }, {}, third);
  assert.equal(row(raw, 'p_1').extra, 50400);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM ad_vat').get()!.n, 1);
});

test('invalid or stale VAT leaves the price unchanged and the verdict intact', async () => {
  for (const vat of [null, undefined, 7, {}, { ...SAID, per_cent: 63000 }, { ...SAID, per_cent: null }, { ...SAID, vat: 'none' }, { ...SAID, rate: 25 }, { ...SAID, lower: 21 }, { ...SAID, most: 1 }, { ...SAID, quote: '' },
    { ...SAID, chars: 5 }, { ...SAID, quote: 'Verkoop onder BTW' }, { ...SAID, listing: 'site-a:9' }, { ...SAID, part: 'garage' }]) {
    const { env, raw } = testDb();
    await send(env, vat, FIRST);
    assert.deepEqual([row(raw, 'p_1').extra, raw.prepare('SELECT COUNT(*) AS n FROM ad_vat').get()!.n, raw.prepare('SELECT COUNT(*) AS n FROM verdicts').get()!.n], [0, 0, 1], JSON.stringify(vat));
  }
});
