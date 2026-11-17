// Same home?, as he sees it: the question (one pair, side by side, facts in his order, the
// photos), where he meets it, and afterwards. The machine's words are facts it checked; the
// run's evidence is hostile text.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, ntfyInbox, post, session, T0, testDb } from '../lib/testdb.ts';

ntfyInbox();
type Env = Parameters<typeof post>[0];
const HOUR = 3_600_000;
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const HOME = { postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat: 50.9966, lon: 4.4487, type: 'apartment', bedrooms: 2, status: 'for_sale' };
const ad = (key: string, property_id: string, data: object, price: number) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data, hash: 'h', row_hash: 'r', price, status: 'for_sale', missed_runs: 0, gone: false };
};
const shared = ['s1', 's2', 's3', 's4', 's5'];
const A_PICS = ['https://img.test/a/a1.jpg', 'https://img.test/a/a2.jpg', ...shared.map((s) => `https://img.test/a/${s}.jpg`)];
const B_PICS = ['https://img.test/b/b1.jpg', ...shared.map((s) => `https://img.test/b/${s}.jpg`)];

async function seed(env: Env, evidence: unknown, over: { a?: object; b?: object } = {}) {
  const res = await post(env, '/api/ingest', { run: run(1),
    properties: [{ ...HOME, id: 'p_a', living_m2: 98, price: 463000, ...over.a }, { ...HOME, id: 'p_b', lat: 50.99669, living_m2: 95, price: 453000, ...over.b }],
    listings: [ad('site-a:611', 'p_a', { agency: 'MODÉLA', parking_indoor: 1, photos: A_PICS }, 463000),
      ad('site-b:613', 'p_b', { agency: 'MODÉLA', parking_indoor: 1, photos: B_PICS }, 453000)] });
  assert.equal(res.status, 200, await res.text());
  const c = await post(env, '/api/ingest', { run: run(2), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence }] });
  assert.equal(c.status, 200, await c.text());
}
const EVIDENCE = { distance_m: 10, floor: { p_a: 1, p_b: 1, from: 'text' }, same_files: shared.map((s) => [`https://img.test/a/${s}.jpg`, `https://img.test/b/${s}.jpg`]) };
const html = async (env: Env, path: string) => (await browse(env, path, { headers: { cookie: await session(env) } })).text();
const main = (page: string) => page.split(/<main class="main"[^>]*>/)[1]!.split('</main>')[0]!;
let n = 0;
async function tapOn(env: Env, path: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...fields, tap: `tap-${String(++n).padStart(8, '0')}` })) body.set(k, v);
  return browse(env, path, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
}

test('nothing shows anywhere while no pair waits', async () => {
  const { env } = testDb();
  await post(env, '/api/ingest', { run: run(1), properties: [{ ...HOME, id: 'p_a' }], listings: [ad('site-a:1', 'p_a', {}, 1)] });
  assert.doesNotMatch(main(await html(env, '/')), /Same home/);
  assert.doesNotMatch(main(await html(env, '/p/p_a')), /Same home|Not the same home|The ads for this home/);
  const settings = await html(env, '/settings');
  assert.match(settings, /Same home\?<small>Nothing to check</, 'Settings lists it, with nothing waiting');
  assert.match(settings.split('<div class="foot">')[1]!.split('</div>')[0]!, /Same home\?<small class="sug" id="rail-same" data-part><\/small>/, 'no count beside it in the rail');
  const empty = main(await html(env, '/same'));
  assert.match(empty, /Nothing left to check/);
  assert.match(empty, /Every pair of ads has an answer/);
});

test('the question: one pair, side by side, each fact once where they agree and split where they differ, in his order', async () => {
  const { env } = testDb();
  await seed(env, EVIDENCE);
  const page = main(await html(env, '/same'));
  assert.match(page, /<h1 class="title" tabindex="-1">Same home\?<span class="vh"> Pair<\/span> <span class="cnt">1 of 1<\/span><\/h1>/);
  assert.match(page, /<p class="why">Both ads are at about the same place on the map\.<\/p>/);
  assert.match(page, /<b>Site A<\/b><a href="https:\/\/www\.site-a\.test\/611"[^>]*>Open ad<\/a>/);
  assert.match(page, /<b>Site B<\/b><a href="https:\/\/www\.site-b\.test\/613"/);
  const rows = [...page.matchAll(/<div class="fr (ag|df)"><span class="k">([^<]+)<\/span>/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(rows, [['Address', 'ag'], ['Floor', 'ag'], ['Living area', 'df'], ['Bedrooms', 'ag'], ['Price', 'df'], ['Parking', 'ag'], ['Agency', 'ag']]);
  assert.match(page, /<span class="both">Voorbeeldsesteenweg, Heffen<\/span><span class="nt2">No number or box in either ad\. Pins 10 m apart\.<\/span>/);
  assert.match(page, /<span class="both">1st<\/span><span class="nt2">from the text of both<\/span>/);
  assert.match(page, /<span class="val">98 m²<i class="vb" style="--r:1\.000"/);
  assert.match(page, /<span class="val">95 m²<i class="vb" style="--r:0\.969"/);
  assert.match(page, /<span class="both">1 indoor place<\/span>/);
  assert.match(page, /<span class="both">MODÉLA<\/span>/);
  // The answer: the heading, two equal buttons, the text button, nothing pressed.
  assert.match(page, /Are these two ads for the same home\?/);
  const buttons = [...page.matchAll(/<button name="answer" value="(\w+)" aria-pressed="(\w+)"( class="on")?>([^<]+)</g)].map((m) => [m[1], m[2], m[4]]);
  assert.deepEqual(buttons, [['same', 'false', 'Same home'], ['different', 'false', 'Two homes']]);
  assert.match(page, /<button class="later" name="answer" value="later">Not sure, ask me later<\/button>/);
  assert.ok(page.indexOf('Are these two ads') < page.indexOf('Photos only in this ad'), 'photos after the answer');
  // The photos: only one ad's, in its column, then the shared files once.
  assert.match(page, /<h2>Photos only in this ad<\/h2>/);
  assert.match(page, /<small>2 of 7<\/small>/);
  assert.match(page, /<small>1 of 6<\/small>/);
  assert.match(page, /The same picture in both ads<small>5<\/small>/);
  assert.equal([...page.matchAll(/img\.test\/b\/s1\.jpg/g)].length, 0, 'a shared file is shown once, from one ad');
  // Never a guess, a likelihood or a picked answer.
  assert.doesNotMatch(page, /probabl|likely|match|%|recommend|same flat|we think|suggest/i);
});

test('parking is read ad by ad, as the home\'s page reads it: a garage two of a side\'s ads list is one garage', async () => {
  const { env } = testDb();
  const res = await post(env, '/api/ingest', { run: run(1),
    properties: [{ ...HOME, id: 'p_a', living_m2: 98, price: 463000 }, { ...HOME, id: 'p_b', lat: 50.99669, living_m2: 98, price: 463000 }],
    listings: [ad('site-a:611', 'p_a', { garage_box: 1 }, 463000), ad('site-c:9', 'p_a', { parking_indoor: 1 }, 463000),
      ad('site-b:613', 'p_b', { garage_box: 1 }, 463000)] });
  assert.equal(res.status, 200, await res.text());
  const c = await post(env, '/api/ingest', { run: run(2), candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place', evidence: EVIDENCE }] });
  assert.equal(c.status, 200, await c.text());
  const page = main(await html(env, '/same'));
  assert.match(page, /<div class="fr ag"><span class="k">Parking<\/span><span class="both">1 garage<\/span>/,
    'one ad lists the garage as a box, the other as an indoor place: one garage, as the other side says');
  // An ad whose details list no place says None, beside the other side's garage.
  const { env: env2 } = testDb();
  await post(env2, '/api/ingest', { run: run(1), properties: [{ ...HOME, id: 'p_a' }, { ...HOME, id: 'p_b' }],
    listings: [ad('site-a:1', 'p_a', { garage_box: 0, parking_outdoor: 0 }, 1), ad('site-b:2', 'p_b', { garage_box: 1 }, 1)] });
  await post(env2, '/api/ingest', { run: run(2), candidates: [{ a: 'p_a', b: 'p_b' }] });
  assert.match(main(await html(env2, '/same')), /<div class="fr df"><span class="k">Parking<\/span><span class="val">None<\/span><span class="val">1 garage<\/span>/);
});

test('the run\'s evidence is hostile: escaped, read only for the keys known, and only for photos the ads have', async () => {
  const { env } = testDb();
  await seed(env, {
    distance_m: '<script>alert(1)</script>', floor: { p_a: '<b>1</b>', p_b: 2, from: '<i>x</i>' }, verdict: 'probably the same home',
    same_files: [['javascript:alert(1)', 'https://img.test/b/s1.jpg'], ['https://evil.test/x.jpg', 'https://evil.test/y.jpg'], ['https://img.test/a/s2.jpg', 'https://img.test/b/s2.jpg']],
    '<img src=x onerror=alert(1)>': 1,
  }, { a: { agency: 'x' } });
  const page = main(await html(env, '/same'));
  assert.doesNotMatch(page, /<script|onerror|javascript:|evil\.test|probably/);
  assert.match(page, /Pins 10 m apart\./, 'the pins are measured from the stored coordinates, not taken from the run');
  assert.match(page, /<div class="fr df"><span class="k">Floor<\/span><span class="val none">Not stated<\/span><span class="val">2nd<\/span>/, 'a floor that is not a number is not stated');
  assert.match(page, /The same picture in both ads<small>1<\/small>/, 'only the pair both ads really hold');
  // A hostile agency name, from a listing, is escaped too.
  const { env: env2 } = testDb();
  await post(env2, '/api/ingest', { run: run(1), properties: [{ ...HOME, id: 'p_a' }, { ...HOME, id: 'p_b' }],
    listings: [ad('site-a:1', 'p_a', { agency: '<img src=x onerror=alert(1)>' }, 1), ad('site-a:2', 'p_b', { agency: '<img src=x onerror=alert(1)>', parking_indoor: '"><svg onload=alert(1)>' }, 1)] });
  await post(env2, '/api/ingest', { run: run(2), candidates: [{ a: 'p_a', b: 'p_b' }] });
  const p2 = main(await html(env2, '/same'));
  assert.doesNotMatch(p2, /<img src=x|<svg onload/);
  assert.match(p2, /<span class="both">&lt;img src=x onerror=alert\(1\)&gt;<\/span>/, 'one value where both ads say the same, escaped');
  const { env: env3 } = testDb();
  await post(env3, '/api/ingest', { run: run(1), properties: [{ ...HOME, id: 'p_a' }, { ...HOME, id: 'p_b' }],
    listings: [ad('site-a:1', 'p_a', { agency: '<img src=x onerror=alert(1)>' }, 1), ad('site-a:2', 'p_b', { agency: '"><svg onload=alert(1)>' }, 1)] });
  await post(env3, '/api/ingest', { run: run(2), candidates: [{ a: 'p_a', b: 'p_b' }] });
  const p3 = main(await html(env3, '/same'));
  assert.doesNotMatch(p3, /<img src=x|<svg onload/);
  assert.match(p3, /<span class="val">&quot;&gt;&lt;svg onload=alert\(1\)&gt;<\/span>/, 'two values where they differ, each escaped');
});

const LOOKED = { says: 'same', sure: 92, why: 'Same kitchen tiles & window <b>', ads: { p_a: ['site-a:611'], p_b: ['site-b:613'] }, model: 'm', at: 1 };
test('what a model saw in the photos stands beside the question, as a suggestion, and is kept with his answer', async () => {
  for (const [looked, line] of [
    [LOOKED, '<b>A model compared the photos: probably one home, 92% sure.</b> Same kitchen tiles &amp; window &lt;b&gt;</p>'],
    [{ ...LOOKED, says: 'other', sure: 80 }, '<b>A model compared the photos: probably two homes, 80% sure.</b>'],
    [{ ...LOOKED, says: 'unsure', sure: 40 }, '<b>A model compared the photos and cannot tell.</b>'],
  ] as const) {
    const { env, raw } = testDb();
    await seed(env, { ...EVIDENCE, looked });
    const page = main(await html(env, '/same'));
    assert.ok(page.includes(line), line);
    assert.doesNotMatch(page, /aria-pressed="true"/, 'no answer is chosen for him');
    assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM properties WHERE merged_into IS NOT NULL`).get() as { n: number }).n, 0, 'and nothing is joined');
    assert.equal(page.match(/<input type="hidden" name="looked" value="1">/g)?.length, 2, 'each of its forms says which look it shows');
    await tapOn(env, '/same/1', { answer: 'different', ads_a: 'site-a:611', ads_b: 'site-b:613', looked: '1' });
    const kept = JSON.parse((raw.prepare(`SELECT data FROM actions WHERE kind = 'same'`).get() as { data: string }).data);
    assert.equal(kept.evidence.looked.says, looked.says, 'his answer keeps what he was shown');
  }
});

test('an answer keeps no word of a model that he was not shown: it came after the page, another replaced it, or the screen has no line for it', async () => {
  const ads = { ads_a: 'site-a:611', ads_b: 'site-b:613' };
  for (const [looked, form] of [[LOOKED, {}], [{ ...LOOKED, at: 2 }, { looked: '1' }], [{ ...LOOKED, ads: { p_a: ['site-a:611'], p_b: ['site-e:9'] } }, {}]] as const) {
    const { env, raw } = testDb();
    await seed(env, { ...EVIDENCE, looked });
    await tapOn(env, '/same/1', { answer: 'later', ...ads, ...form });
    const { evidence } = JSON.parse((raw.prepare(`SELECT data FROM actions WHERE kind = 'same'`).get() as { data: string }).data);
    assert.deepEqual(evidence, EVIDENCE, 'the rest of what he was shown is kept');
    const pair = raw.prepare(`SELECT evidence FROM match_candidates WHERE id = 1`).get() as { evidence: string };
    assert.equal(JSON.parse(pair.evidence).looked.says, 'same', 'and the pair keeps the word');
  }
  const { env } = testDb();
  await seed(env, { ...EVIDENCE, looked: { ...LOOKED, ads: { p_a: ['site-a:611'], p_b: ['site-e:9'] } } });
  assert.doesNotMatch(await html(env, '/same'), /name="looked"/, 'no line, no name for it');
  assert.equal((await tapOn(env, '/same/1', { answer: 'later', ...ads, looked: 'x' })).status, 400);
});

test('what a model saw is not shown once either home holds another ad, nor when it is not in the form the run sends', async () => {
  const { env } = testDb();
  await seed(env, { ...EVIDENCE, looked: LOOKED });
  await post(env, '/api/ingest', { run: run(3), listings: [ad('site-e:9', 'p_b', { photos: B_PICS }, 453000)], candidates: [{ a: 'p_a', b: 'p_b', reason: 'same place' }] });
  assert.doesNotMatch(main(await html(env, '/same')), /A model compared/);
  for (const bad of ['same', { ...LOOKED, says: 'yes' }, { ...LOOKED, sure: 101 }, { ...LOOKED, sure: '92' }, { ...LOOKED, why: 'x'.repeat(201) }, { ...LOOKED, ads: null }, { ...LOOKED, ads: { p_a: 'site-a:611', p_b: [] } }]) {
    const made = testDb();
    await seed(made.env, { ...EVIDENCE, looked: bad });
    const page = main(await html(made.env, '/same'));
    assert.match(page, /Pins 10 m apart/);
    assert.doesNotMatch(page, /A model compared/, JSON.stringify(bad));
  }
});

test('where he meets it: one quiet row on Opportunities, and a line on each home\'s page', async () => {
  const { env } = testDb();
  await seed(env, EVIDENCE);
  const home = main(await html(env, '/'));
  assert.match(home, /<a class="task same" href="\/same"><span class="pr"><img src="https:\/\/img\.test\/a\/a1\.jpg"[^>]*><img src="https:\/\/img\.test\/b\/b1\.jpg"[^>]*><\/span><span class="txt"><b>Same home\?<\/b><small>Two ads on Voorbeeldsesteenweg, Heffen<\/small>/);
  const a = main(await html(env, '/p/p_a'));
  assert.match(a, /<a class="alsoq" href="\/same\/1">.*<b>Same home as this ad\?<\/b><small>Voorbeeldsesteenweg, 95 m², € 453\.000<\/small>/);
  const b = main(await html(env, '/p/p_b'));
  assert.match(b, /<small>Voorbeeldsesteenweg, 98 m², € 463\.000<\/small>/);
  // A push opens a decision: he answers first; the question about its ads follows, with the ads.
  assert.ok(a.indexOf('<form class="ans"') < a.indexOf('alsoq') && a.indexOf('alsoq') < a.indexOf('id="ads-p_a"'), 'under his answer, above the ads');
  const settings = await html(env, '/settings');
  assert.match(settings, /Same home\?<small class="sug">1 question to answer</);
});

test('after a tap: the chosen button fills, one line says what happened, with Undo; the next pair is one tap away', async () => {
  const { env } = testDb();
  await seed(env, EVIDENCE);
  const res = await tapOn(env, '/same/1', { answer: 'different', from: 'same' });
  const part = await res.text();
  assert.match(part, /^<div class="stack" id="stack" data-part data-pair="1" data-n="" data-url="\/same\/1">/, 'a form without a place in the stack: the pair stays');
  assert.match(part, /<section class="askbar done" id="pair-1" aria-label="Your answer">/);
  assert.match(part, /<button name="answer" value="different" aria-pressed="true" class="on">Two homes/);
  assert.match(part, /<b>Kept as two homes\.<\/b> Not asked again\./);
  assert.match(part, /name="undoes" value="\d+"><button class="link" name="answer" value="undo">Undo<\/button>/);
  assert.doesNotMatch(part, /Not sure, ask me later/);
  // Afterwards each home says it, with Change.
  const a = main(await html(env, '/p/p_a'));
  assert.match(a, /Not the same home as Voorbeeldsesteenweg, 95 m² \(your answer, \d+ \w+\)\. <a href="\/same\/1">Change<\/a>/);
  assert.doesNotMatch(a, /Same home as this ad/);
  // His answers under Settings.
  const answers = main(await html(env, '/same/answers'));
  assert.match(answers, /Nothing to check/);
  assert.match(answers, /Voorbeeldsesteenweg, 98 and 95 m²<small>Your answer, \d+ \w+<\/small>/);
  assert.match(answers, /Two homes<a href="\/same\/1">Change/);
  // Changed: Same home, from the pair's page.
  const same = await (await tapOn(env, '/same/1', { answer: 'same', from: 'same' })).text();
  assert.match(same, /<b>Joined\.<\/b> One home now, with both ads\./);
  const joined = main(await html(env, '/p/p_a'));
  assert.match(joined, /Also on Site B\. <a href="#ads-p_a">The ads<\/a>/);
  assert.match(joined, /<h2>The ads for this home<\/h2>/);
  assert.doesNotMatch(joined, /Also on Site A/, 'not the portal of its own first ad');
  assert.match(joined, /The first ad of this home/);
  assert.match(joined, /Joined by you, \d+ \w+<\/small><\/span><form method="post" action="\/p\/p_a\/separate" data-live/);
  assert.doesNotMatch(joined, /<h2>Listed on<\/h2>/, 'the ads take the place of the list of portals');
  assert.match(main(await html(env, '/same/answers')), /Voorbeeldsesteenweg, Site A and Site B/);
  // Not this home: its own home again, with Undo, in place.
  const sep = await (await tapOn(env, '/p/p_a/separate', { listing: 'site-b:613', from: 'home', home: 'p_a' })).text();
  assert.match(sep, /<div id="sameline-p_a" data-part data-home="p_a">/);
  assert.match(sep, /<li class="gone">.*Its own home again, just now/s);
  assert.match(sep, /action="\/same\/1" data-live data-said data-once><input type="hidden" name="from" value="home"><input type="hidden" name="home" value="p_a">/);
  const undo = sep.match(/name="undoes" value="(\d+)"/)![1]!;
  const back = await (await tapOn(env, '/same/1', { answer: 'undo', undoes: undo, from: 'home', home: 'p_a' })).text();
  assert.match(back, /Joined by you/, 'joined again');
});
