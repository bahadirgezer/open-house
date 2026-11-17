// The same-home question, as he sees it: a reply only ever redraws its own home
// (5), the line that says why he is asked says only what the run's reason states (10), and the
// counts beside "Same home?" are never stale (12).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, ntfyInbox, post, session, T0, testDb } from '../lib/testdb.ts';

ntfyInbox();
type Env = Parameters<typeof post>[0];
const HOUR = 3_600_000;
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, over: object = {}) => ({ id, postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat: 50.9966, lon: 4.4487,
  type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale', ...over });
const ad = (key: string, property_id: string, data: object = {}) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: 'h', row_hash: 'r', price: 463000, status: 'for_sale', missed_runs: 0, gone: false };
};
const send = async (env: Env, body: unknown, expect = 200) => {
  const res = await post(env, '/api/ingest', body);
  assert.equal(res.status, expect, await res.clone().text());
};
const html = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const main = (page: string) => page.split(/<main class="main"[^>]*>/)[1]!.split('</main>')[0]!;
let n = 0;
async function tapOn(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, tap: `prv-${String(++n).padStart(8, '0')}` })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const PORTAL = ['site-a', 'site-e', 'site-b', 'site-c'];
async function seed(env: Env, ids: string[], pairs: Array<[string, string, string?]>) {
  await send(env, { run: run(1), properties: ids.map((x, i) => home(`p_${x}`, { lat: 50.9966 + i / 100000 })),
    listings: ids.map((x, i) => ad(`${PORTAL[i % 4]}:${x}`, `p_${x}`, { photos: [`https://img.test/${x}/1.jpg`] })) });
  if (pairs.length) await send(env, { run: run(2), candidates: pairs.map(([a, b, reason]) => ({ a: `p_${a}`, b: `p_${b}`, reason: reason ?? 'same place' })) });
}

// ---------------------------------------------------------------- 5. a reply only ever redraws its own home

test('5. the parts of a home\'s page that an answer about its ads redraws carry the home in their id, and every form says which home it was drawn for', async () => {
  const { env } = testDb();
  await seed(env, ['a', 'b', 'c'], [['a', 'b']]);
  await tapOn(env, '/same/1', { answer: 'same', pair: '1' });
  const page = main(await html(env, '/p/p_a'));
  assert.match(page, /<div id="sameline-p_a" data-part data-home="p_a">/);
  assert.match(page, /<section class="adsec" id="ads-p_a" data-part data-home="p_a"/);
  assert.doesNotMatch(page, /id="(sameline|ads)"/, 'no id shared by every home');
  assert.match(page, /<a href="#ads-p_a">The ads<\/a>/);
  const forms = page.match(/<form[^>]+action="\/p\/p_a\/separate"[^>]*>[\s\S]*?<\/form>/g)!;
  assert.equal(forms.length, 1);
  assert.match(forms[0]!, /<input type="hidden" name="home" value="p_a">/);
  // A home with nothing to say still has its two parts, so a reply always finds its place and no other.
  const other = main(await html(env, '/p/p_c'));
  assert.match(other, /<div id="sameline-p_c" data-part data-home="p_c"><\/div>/);
  assert.match(other, /<section class="adsec" id="ads-p_c" data-part data-home="p_c"><\/section>/);
  // The reply names its home, part by part.
  const reply = await (await tapOn(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).text();
  assert.match(reply, /^<div id="sameline-p_a" data-part data-home="p_a">/);
  assert.match(reply, /<section class="adsec" id="ads-p_a" data-part data-home="p_a"/);
  assert.match(reply, /<div id="history-p_a" data-part data-home="p_a"/, 'what he did on the ad that left is no longer this home\'s History');
  assert.doesNotMatch(reply, /id="[a-z]+-p_(b|c)"/);
  // Undo beside the ad that left is a form of this home's page, and says so.
  const undo = reply.match(/<form[^>]+action="\/same\/1"[^>]*>[\s\S]*?<\/form>/)![0]!;
  assert.match(undo, /name="from" value="home"/);
  assert.match(undo, /name="home" value="p_a"/);
});

test('5. a post whose form was drawn for another home, or for another pair, is refused and stores nothing', async () => {
  const { env, raw } = testDb();
  await seed(env, ['a', 'b', 'c', 'd'], [['a', 'b'], ['c', 'd']]);
  await tapOn(env, '/same/1', { answer: 'same', pair: '1' });
  const count = () => Number((raw.prepare(`SELECT COUNT(*) AS n FROM actions`).get() as any).n);
  const before = count();
  for (const live of [true, false]) {
    assert.equal((await tapOn(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_c' }, live)).status, 409, 'Not this home, drawn for another home');
    assert.equal((await tapOn(env, '/same/2', { answer: 'different', pair: '1' }, live)).status, 409, 'an answer drawn for another pair');
    assert.equal((await tapOn(env, '/same/1', { answer: 'different', from: 'home', home: 'p_c' }, live)).status, 409, 'an answer from the page of a home the pair is not about');
  }
  assert.equal(count(), before);
  assert.equal((raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_b'`).get() as any).merged_into, 'p_a');
  // The pair's own forms say which pair they were drawn for.
  const forms = main(await html(env, '/same/2')).match(/<form[^>]+action="\/same\/2"[^>]*>[\s\S]*?<\/form>/g)!;
  assert.ok(forms.length >= 2);
  for (const f of forms) assert.match(f, /<input type="hidden" name="pair" value="2">/);
});

test('5. the page script puts a reply only in the part of the home it names', async () => {
  const { env } = testDb();
  await seed(env, ['a', 'b'], [['a', 'b']]);
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(await html(env, '/p/p_a'))![1]!;
  assert.match(js, /document\.getElementById\(id\)/);
  assert.match(js, /forget\(\);cur\.replaceWith\(d\)/, 'opening another home in place drops the replies held for the last one');
});

// ---------------------------------------------------------------- 10. the line that says why

const WHY = /<p class="why">([^<]*)<\/p>/;

test('10. the line that says why he is asked is a fixed sentence for the run\'s reason, and says nothing the reason does not', async () => {
  const cases: Array<[string, RegExp]> = [
    ['same certificate, different address', /^Both ads give the same energy certificate, at two different addresses\.$/],
    ['same certificate, different facts', /^Both ads give the same energy certificate, and facts that differ\.$/],
    ['same certificate, far apart', /^Both ads give the same energy certificate, at two places far apart\.$/],
    ['same address, no box', /^Both ads give the same address, without a box\.$/],
    ['same address, different facts', /^Both ads give the same address, and facts that differ\.$/],
    ['same building', /^Both ads are in the same building\.$/],
    ['same place', /^Both ads are at about the same place on the map\.$/],
    ['same street and number, another postcode', /^Both ads give the same street and number, under two postcodes\.$/],
    ['one of several homes at this address', /^More than one home is stored at this address\.$/],
    ['address, and you answered on both', /^You answered on both of these, so only you can say whether they are one home\.$/],
    ['certificate, in a group that is not settled', /^These two are part of a group of ads the rules could not settle\.$/],
    ['a reason nobody has written a sentence for', /^The rules could not tell whether these are one home\.$/],
    ['', /^The rules could not tell whether these are one home\.$/],
    ['<b>probably the same</b>', /^The rules could not tell whether these are one home\.$/],
  ];
  for (const [reason, sentence] of cases) {
    const { env } = testDb();
    // Two houses at numbers 12 and 14: nothing about a missing box or number is true of them.
    await send(env, { run: run(1), properties: [home('p_a', { number: '12', type: 'house' }), home('p_b', { number: '14', type: 'house' })],
      listings: [ad('site-a:a', 'p_a'), ad('site-e:b', 'p_b')] });
    await send(env, { run: run(2), candidates: [{ a: 'p_a', b: 'p_b', reason }] });
    const page = main(await html(env, '/same/1'));
    const why = WHY.exec(page)?.[1] ?? '';
    assert.match(why, sentence, reason);
    assert.doesNotMatch(page, /Neither ad gives|Only one ad gives|could not tell from the addresses/, reason);
    assert.doesNotMatch(why, /probabl|likely|match|%/i);
  }
});

test('10. a pair made when he took a join of the rules apart says that, not that the rules could not tell', async () => {
  const { env } = testDb();
  await seed(env, ['a', 'b'], []);
  await send(env, { run: run(3), merges: [{ from: 'p_b', into: 'p_a', rule: 'place and facts' }] });
  await tapOn(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' });
  assert.equal(WHY.exec(main(await html(env, '/same/1')))?.[1], 'The rules had joined these two ads; you took them apart.');
});

// ---------------------------------------------------------------- 12. counts that are never stale

test('12. an answer in place carries the count in the rail and the header\'s "N of M", so neither is stale', async () => {
  const { env } = testDb();
  await seed(env, ['a', 'b', 'c', 'd'], [['a', 'b'], ['c', 'd']]);
  const page = await html(env, '/same/1');
  assert.match(page, /Same home\?<small class="sug" id="rail-same" data-part>2<\/small>/, 'the rail counts the pairs that wait');
  assert.match(main(page), /<span class="cnt">1 of 2<\/span>/);
  // The page's forms say its place in the stack: the answer brings the next pair, one further on.
  const reply = await (await tapOn(env, '/same/1', { answer: 'different', pair: '1', n: '1' })).text();
  assert.match(reply, /<small class="sug" id="rail-same" data-part>1<\/small>/, 'one pair waits now');
  assert.match(reply, /data-pair="2" data-n="2"/);
  assert.match(reply, /<span class="cnt">2 of 2<\/span>/, 'the second of the two');
  // Undo: it waits again, and both say so.
  const undo = reply.match(/name="undoes" value="(\d+)"/)![1]!;
  const back = await (await tapOn(env, '/same/1', { answer: 'undo', undoes: undo, pair: '1', n: '1' })).text();
  assert.match(back, /<small class="sug" id="rail-same" data-part>2<\/small>/);
  assert.match(back, /<span class="cnt">1 of 2<\/span>/);
  // On a home's page too: Not this home may bring nothing back to ask, but the count is what is so.
  await tapOn(env, '/same/1', { answer: 'same', pair: '1' });
  const part = await (await tapOn(env, '/p/p_a/separate', { listing: 'site-e:b', home: 'p_a' })).text();
  assert.match(part, /<small class="sug" id="rail-same" data-part>1<\/small>/);
  // With none waiting the rail says nothing, in the same place.
  const { env: quiet } = testDb();
  await seed(quiet, ['a'], []);
  assert.match(await html(quiet, '/settings'), /Same home\?<small class="sug" id="rail-same" data-part><\/small>/);
});
