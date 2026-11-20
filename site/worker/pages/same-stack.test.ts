// Same home? as a stack: the pairs that wait go by one at a time
// on one page. An answer saves as it always has, and the next pair comes in place: "2 of 3"
// beside the title, a line for a few seconds about the pair he answered, with its Undo, and
// Undo brings that pair back where it was. Without script the same forms post and land on the
// next pair. When nothing is left the page says so, with the way back to Today.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, ntfyInbox, post, session, T0, testDb, whoOf } from '../lib/testdb.ts';
import { renderPair } from './same.ts';

ntfyInbox();
type Env = Parameters<typeof post>[0];
type Raw = ReturnType<typeof testDb>['raw'];
const HOUR = 3_600_000;
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, i: number) => ({ id, postcode: '2801', street: 'Teststraat', number: String(10 + i), box: null, lat: 50.9965 + i / 1000, lon: 4.4486,
  type: 'apartment', bedrooms: 2, living_m2: 90 + i, price: 400000 + i * 1000, status: 'for_sale' });
const ad = (key: string, property_id: string, i: number) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data: { photos: [`https://img.test/${source_id}.jpg`] },
    hash: 'h', row_hash: 'r', price: 400000 + i * 1000, status: 'for_sale', missed_runs: 0, gone: false };
};

/** `count` pairs that wait, the oldest first: two homes of one ad each, a few metres apart. Answers their ids. */
async function seed(env: Env, raw: Raw, count: number): Promise<number[]> {
  const ids = Array.from({ length: count }, (_, i) => i);
  const res = await post(env, '/api/ingest', { run: run(1), properties: ids.flatMap((i) => [home(`p_${i}a`, 2 * i), home(`p_${i}b`, 2 * i + 1)]),
    listings: ids.flatMap((i) => [ad(`site-a:${i}a`, `p_${i}a`, i), ad(`site-e:${i}b`, `p_${i}b`, i)]) });
  assert.equal(res.status, 200, await res.text());
  const c = await post(env, '/api/ingest', { run: run(2), candidates: ids.map((i) => ({ a: `p_${i}a`, b: `p_${i}b`, reason: 'same place' })) });
  assert.equal(c.status, 200, await c.text());
  return ids.map((i) => Number((raw.prepare(`SELECT id FROM match_candidates WHERE a = ? AND b = ?`).get(`p_${i}a`, `p_${i}b`) as { id: number }).id));
}

const page = async (env: Env, path: string) => (await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env) } })).text();
const main = (html: string) => html.split(/<main class="main"[^>]*>/)[1]!.split('</main>')[0]!;
/** The stack, the one part of the page an answer redraws. */
const stackOf = (html: string) => {
  const at = html.indexOf('<div class="stack" id="stack"');
  assert.ok(at >= 0, 'the stack is on the page');
  return html.slice(at);
};
const attrs = (html: string) => {
  const open = /<div class="stack" id="stack" data-part([^>]*)>/.exec(html);
  assert.ok(open, 'the stack opens with its attributes');
  return Object.fromEntries([...open![1]!.matchAll(/data-([a-z]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
};
const countOf = (html: string) => /<span class="cnt">([^<]*)<\/span>/.exec(stackOf(html))?.[1] ?? null;
const lineOf = (html: string) => /<div class="sv"><span class="said">(?:<span>(.*?)<\/span>)?<\/span>/.exec(stackOf(html))?.[1] ?? '';

let n = 0;
async function tap(env: Env, pair: number, fields: Record<string, string>, live = true, id = `stk-${String(++n).padStart(8, '0')}`) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ pair: String(pair), from: 'same', ...fields, tap: id })) body.set(k, v);
  return browse(env, `/same/${pair}`, { method: 'POST', redirect: 'manual', body, headers: { cookie: await session(env), 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const reply = async (res: Response) => {
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(res.headers.get('x-live'), '1');
  const html = await res.text();
  assert.doesNotMatch(html, /<html|<script|<body/i, 'a part of the page, not a page');
  return html;
};
const lastClick = (raw: Raw, pair: number) => Number((raw.prepare(`SELECT MAX(id) AS id FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = ?`).get(pair) as { id: number }).id);
const answers = (raw: Raw) => raw.prepare(`SELECT json_extract(data, '$.pair') AS pair, json_extract(data, '$.answer') AS answer FROM actions WHERE kind = 'same' ORDER BY id`).all()
  .map((r: any) => [Number(r.pair), String(r.answer)]);
/** Where every ad is, which homes are joined, and what each pair stands at: all an answer moves. */
const state = (raw: Raw) => ({
  homes: raw.prepare(`SELECT id, merged_into, address_key, address_slot FROM properties ORDER BY id`).all().map((r: any) => ({ ...r })),
  ads: raw.prepare(`SELECT key, property_id FROM listings ORDER BY key`).all().map((r: any) => ({ ...r })),
  pairs: raw.prepare(`SELECT id, decided, later_at, ads_a, ads_b FROM match_candidates ORDER BY id`).all().map((r: any) => ({ ...r })),
});
const undoOf = (html: string) => /<form method="post" action="\/same\/(\d+)" data-live data-said data-once>((?:<input [^>]+>)+)<button class="link" name="answer" value="undo">/.exec(stackOf(html));
const hidden = (inputs: string, name: string) => new RegExp(`<input type="hidden" name="${name}" value="([^"]*)">`).exec(inputs)?.[1] ?? null;

test('the stack: "Same home?" with "1 of 3" in its heading, why he is asked, the two ads, the facts, and the answers, each form saying its place', async () => {
  const { env, raw } = testDb();
  const [p1] = await seed(env, raw, 3);
  const whole = await page(env, '/same');
  const html = main(whole);
  assert.deepEqual(attrs(html), { pair: String(p1), n: '1', url: `/same/${p1}` });
  assert.match(html, /<h1 class="title" tabindex="-1">Same home\?<span class="vh"> Pair<\/span> <span class="cnt">1 of 3<\/span><\/h1>/, 'the count is in the heading, read with it');
  assert.match(html, /<p class="why">Both ads are at about the same place on the map\.<\/p>/);
  assert.equal((stackOf(html).match(/>Open ad</g) ?? []).length, 2, 'each ad, with its portal and Open ad');
  assert.match(html, /<div class="fx">/);
  assert.match(html, /<button name="answer" value="same" aria-pressed="false">Same home<\/button><button name="answer" value="different" aria-pressed="false">Two homes<\/button>/);
  assert.match(html, /<button class="later" name="answer" value="later">Not sure, ask me later<\/button>/);
  const forms = stackOf(html).match(/<form[^>]+action="\/same\/\d+"[^>]*>[\s\S]*?<\/form>/g)!;
  assert.equal(forms.length, 2);
  for (const f of forms) assert.match(f, /<input type="hidden" name="n" value="1">/, 'every answer says where in the stack it was given');
  assert.doesNotMatch(html, /Next pair/, 'the next pair comes by itself');
  // The way back is the home screen, under the name the tab bar gives it.
  const tab = /<a href="\/"[^>]*>(?:<svg[\s\S]*?<\/svg>)<span>([^<]+)<\/span>(?:<b class="tbadge"[^>]*>[\s\S]*?<\/b>)?<\/a>/.exec(whole)![1]!;
  assert.match(html, new RegExp(`<a class="back phone" href="/">(?:<svg[\\s\\S]*?</svg>)${tab}</a>`));
  // What a screen reader is told when a pair comes in place is said through the page's one live
  // region (#said), outside what is redrawn: the stack has none of its own.
  assert.doesNotMatch(html, /id="stack-say"/);
  assert.ok(html.indexOf('id="said"') < html.indexOf('id="stack"'), 'before the stack');
});

test('an answer brings the next pair in place: "2 of 3", a line about pair 1 with its Undo, and the rail one fewer', async () => {
  const { env, raw } = testDb();
  const [p1, p2, p3] = await seed(env, raw, 3);
  const r1 = await reply(await tap(env, p1!, { answer: 'same', n: '1' }));
  assert.match(r1, /^<div class="stack" id="stack" data-part/, 'the reply is the stack, redrawn');
  assert.deepEqual(attrs(r1), { pair: String(p2), n: '2', url: `/same/${p2}?n=2` });
  assert.equal(countOf(r1), '2 of 3');
  assert.match(r1, /<section class="askbar" id="pair-\d+" aria-label="Your answer" data-toast>/, 'the line is shown for a few seconds');
  assert.equal(lineOf(r1), '<b>Joined.</b> Pair 1 is one home now.');
  const undo = undoOf(r1)!;
  assert.equal(Number(undo[1]), p1, 'Undo is about pair 1');
  assert.equal(hidden(undo[2]!, 'undoes'), String(lastClick(raw, p1!)));
  assert.equal(hidden(undo[2]!, 'n'), '1');
  for (const f of stackOf(r1).match(/<form[^>]+action="\/same\/\d+"[^>]*>[\s\S]*?<\/form>/g)!.filter((f) => !/value="undo"/.test(f))) {
    assert.match(f, new RegExp(`action="/same/${p2}"`));
    assert.match(f, /<input type="hidden" name="n" value="2">/);
  }
  assert.match(r1, /<small class="sug" id="rail-same" data-part>2<\/small>/);
  // Saved as it always was: his click, and the two homes are one.
  assert.deepEqual(answers(raw), [[p1, 'same']]);
  assert.equal((raw.prepare(`SELECT decided FROM match_candidates WHERE id = ?`).get(p1) as any).decided, 'same');
  assert.equal((raw.prepare(`SELECT merged_into FROM properties WHERE id = 'p_0b'`).get() as any).merged_into, 'p_0a');
  // Two homes and Not sure go on too, each with its own line.
  const r2 = await reply(await tap(env, p2!, { answer: 'different', n: '2' }));
  assert.deepEqual(attrs(r2), { pair: String(p3), n: '3', url: `/same/${p3}?n=3` });
  assert.equal(countOf(r2), '3 of 3');
  assert.equal(lineOf(r2), '<b>Two homes.</b> Pair 2 is not asked again.');
  const r3 = await reply(await tap(env, p3!, { answer: 'later', n: '3' }));
  assert.equal(lineOf(r3), '<b>Set aside.</b> Pair 3 comes back if an ad changes.');
  assert.deepEqual(answers(raw), [[p1, 'same'], [p2, 'different'], [p3, 'later']]);
});

test('Undo puts back exactly what the answer changed, and brings that pair back at its place in the stack', async () => {
  for (const answer of ['same', 'different', 'later']) {
    const { env, raw } = testDb();
    const [p1, p2] = await seed(env, raw, 3);
    const before = state(raw);
    const moved = await reply(await tap(env, p1!, { answer, n: '1' }));
    assert.equal(attrs(moved).pair, String(p2), answer);
    assert.notDeepEqual(state(raw), before, `${answer} changed something`);
    const undo = undoOf(moved)!;
    const back = await reply(await tap(env, p1!, { answer: 'undo', undoes: hidden(undo[2]!, 'undoes')!, n: hidden(undo[2]!, 'n')! }));
    assert.deepEqual(state(raw), before, `${answer}: every ad, home and pair as it was`);
    assert.deepEqual(attrs(back), { pair: String(p1), n: '1', url: `/same/${p1}` }, answer);
    assert.equal(countOf(back), '1 of 3', answer);
    assert.equal(lineOf(back), '<b>Undone.</b> Pair 1 is back.', answer);
    assert.match(back, /data-toast>/, answer);
    assert.equal(undoOf(back), null, `${answer}: nothing more to undo`);
    assert.match(back, /<button name="answer" value="same" aria-pressed="false">Same home<\/button><button name="answer" value="different" aria-pressed="false">Two homes<\/button>/, answer);
    assert.match(back, /<small class="sug" id="rail-same" data-part>3<\/small>/, answer);
    assert.equal(attrs(main(await page(env, '/same'))).pair, String(p1), `${answer}: it waits again, the oldest first`);
  }
});

test('the last pair: nothing left, said plainly, with the way back to Today; its Undo brings it back', async () => {
  const { env, raw } = testDb();
  const [p1] = await seed(env, raw, 1);
  const tab = /<a href="\/"[^>]*>(?:<svg[\s\S]*?<\/svg>)<span>([^<]+)<\/span>(?:<b class="tbadge"[^>]*>[\s\S]*?<\/b>)?<\/a>/.exec(await page(env, '/same'))![1]!;
  const done = await reply(await tap(env, p1!, { answer: 'different', n: '1' }));
  assert.deepEqual(attrs(done), { pair: '', n: '', url: '/same' });
  assert.match(done, /<h1 class="title" tabindex="-1">Same home\?<\/h1>/);
  assert.match(done, /<b>Nothing left to check<\/b>Every pair of ads has an answer\./);
  assert.match(done, new RegExp(`<a class="btn" href="/">Back to ${tab}</a>`));
  assert.equal(countOf(done), null, 'no count when nothing is left');
  assert.equal(lineOf(done), '<b>Two homes.</b> Pair 1 is not asked again.');
  assert.match(done, /<small class="sug" id="rail-same" data-part><\/small>/);
  const undo = undoOf(done)!;
  const back = await reply(await tap(env, p1!, { answer: 'undo', undoes: hidden(undo[2]!, 'undoes')!, n: '1' }));
  assert.deepEqual(attrs(back), { pair: String(p1), n: '1', url: `/same/${p1}` });
  assert.equal(countOf(back), '1 of 1');
  // The page itself, with nothing waiting: the same words, no line, and nothing to answer.
  await tap(env, p1!, { answer: 'same', n: '1' });
  const empty = main(await page(env, '/same'));
  assert.deepEqual(attrs(empty), { pair: '', n: '', url: '/same' });
  assert.match(empty, /Nothing left to check/);
  assert.match(empty, new RegExp(`<a class="btn" href="/">Back to ${tab}</a>`));
  assert.doesNotMatch(empty, /<form|data-toast/);
});

test('without script the same forms post: an answer lands on the next pair, with its line and Undo, and Undo lands on the pair again', async () => {
  const { env, raw } = testDb();
  const [p1, p2] = await seed(env, raw, 3);
  const res = await tap(env, p1!, { answer: 'same', n: '1' }, false);
  assert.equal(res.status, 303);
  const to = res.headers.get('location')!;
  assert.equal(to, `/same?n=2&after=${p1}`);
  const next = main(await page(env, to));
  assert.deepEqual(attrs(next), { pair: String(p2), n: '2', url: `/same/${p2}?n=2` });
  assert.equal(countOf(next), '2 of 3');
  assert.equal(lineOf(next), '<b>Joined.</b> Pair 1 is one home now.');
  const undo = undoOf(next)!;
  assert.equal(hidden(undo[2]!, 'undoes'), String(lastClick(raw, p1!)));
  const back = await tap(env, p1!, { answer: 'undo', undoes: hidden(undo[2]!, 'undoes')!, n: '1' }, false);
  assert.equal(back.status, 303);
  assert.equal(back.headers.get('location'), `/same/${p1}`);
  const again = main(await page(env, `/same/${p1}`));
  assert.equal(countOf(again), '1 of 3');
  assert.deepEqual(answers(raw), [[p1, 'same'], [p1, 'undo']]);
  // A line an address names is said only for an answer of a moment ago.
  await tap(env, p1!, { answer: 'later', n: '1' }, false);
  const later = await (await renderPair(env, await whoOf(env), Date.now() + 3 * 60_000, null, new URL(`https://house.test/same?n=2&after=${p1}`))).text();
  assert.equal(lineOf(main(later)), '', 'not three minutes on');
  assert.equal(undoOf(main(later)), null);
  // And the line is about the pair's latest click only, never an Undo.
  await tap(env, p2!, { answer: 'different', n: '2' });
  await tap(env, p2!, { answer: 'undo', undoes: String(lastClick(raw, p2!)), n: '2' });
  const p2back = main(await page(env, `/same?n=2&after=${p2}`));
  assert.equal(lineOf(p2back), '');
  assert.equal(attrs(p2back).pair, String(p2), 'the pair he took back is the oldest that waits');
});

test('an answer that cannot be done stays on its pair, at its place, and says why', async () => {
  const { env, raw } = testDb();
  const [p1] = await seed(env, raw, 2);
  // The two homes the ads of pair 1 are in now hold his Two homes on another pair: Same home here may not go against it.
  await post(env, '/api/ingest', { run: run(3), properties: [home('p_c', 7), home('p_d', 8)], listings: [ad('site-b:c', 'p_c', 7), ad('site-b:d', 'p_d', 8)] });
  await post(env, '/api/ingest', { run: run(4), merges: [{ from: 'p_0a', into: 'p_c' }, { from: 'p_0b', into: 'p_d' }] });
  await post(env, '/api/ingest', { run: run(5), candidates: [{ a: 'p_c', b: 'p_d', reason: 'same place' }] });
  const other = Number((raw.prepare(`SELECT id FROM match_candidates WHERE a = 'p_c' AND b = 'p_d'`).get() as { id: number }).id);
  assert.equal((await tap(env, other, { answer: 'different' })).status, 200);
  const before = state(raw);
  const said = await reply(await tap(env, p1!, { answer: 'same', n: '1' }));
  assert.deepEqual(attrs(said), { pair: String(p1), n: '1', url: `/same/${p1}` }, 'the same pair, at the same place');
  assert.match(lineOf(said), /^<b>Not joined\.<\/b> You answered that two of these ads are two homes/);
  assert.doesNotMatch(said, /data-toast/);
  assert.deepEqual(state(raw), before, 'nothing stored');
  const plain = await tap(env, p1!, { answer: 'same', n: '1' }, false);
  assert.match(plain.headers.get('location') ?? '', new RegExp(`^/same/${p1}\\?said=answered_two&t=[0-9]{13}&n=1#pair-${p1}$`));
});

test('the count says how many pairs wait in all, not the fifty the list stops at', async () => {
  const { env, raw } = testDb();
  const home1 = raw.prepare(`INSERT INTO properties (id, postcode, price, first_seen, last_seen) VALUES (?, '2800', 400000, 1000, 1000)`);
  const ad1 = raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, first_seen, last_seen)
                           VALUES (?, ?, 'site-a', ?, 'https://x/', '{}', 'h', 'r', 1000, 1000)`);
  const pair = raw.prepare(`INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b) VALUES (?, ?, 'same place', ?, ?, ?)`);
  for (let i = 0; i < 55; i++) {
    const [a, b] = [`p_${String(i).padStart(2, '0')}a`, `p_${String(i).padStart(2, '0')}b`];
    for (const id of [a, b]) { home1.run(id); ad1.run(`site-a:${id}`, id, id); }
    pair.run(a, b, 1_000 + i, JSON.stringify([`site-a:${a}`]), JSON.stringify([`site-a:${b}`]));
  }
  const first = main(await page(env, '/same'));
  assert.equal(countOf(first), '1 of 55');
  const p = Number(attrs(first).pair);
  assert.equal(countOf(await reply(await tap(env, p, { answer: 'different', n: '1' }))), '2 of 55');
  // A pair far down the list, opened on its own: it starts a stack of its own, and still counts every pair.
  const deep = Number((raw.prepare(`SELECT id FROM match_candidates WHERE a = 'p_53a'`).get() as { id: number }).id);
  assert.equal(countOf(main(await page(env, `/same/${deep}`))), '1 of 54');
  assert.equal(countOf(main(await page(env, `/same/${deep}?n=7`))), '7 of 60');
});

test('a pair opened from a home\'s page starts the stack at 1, and its answer goes on to the oldest pair that waits', async () => {
  const { env, raw } = testDb();
  const [p1, , p3] = await seed(env, raw, 3);
  const opened = main(await page(env, `/same/${p3}`));
  assert.deepEqual(attrs(opened), { pair: String(p3), n: '1', url: `/same/${p3}` });
  assert.equal(countOf(opened), '1 of 3');
  const next = await reply(await tap(env, p3!, { answer: 'different', n: '1' }));
  assert.deepEqual(attrs(next), { pair: String(p1), n: '2', url: `/same/${p1}?n=2` });
  assert.equal(countOf(next), '2 of 3');
  assert.equal(lineOf(next), '<b>Two homes.</b> Pair 1 is not asked again.');
  // An address that names a place in the stack keeps it, for a reload.
  assert.equal(countOf(main(await page(env, `/same/${p1}?n=2`))), '2 of 3');
  for (const bad of ['0', '-1', 'x', '1e9', '99999999']) assert.equal(countOf(main(await page(env, `/same/${p1}?n=${bad}`))), '1 of 2', bad);
});

test('a pair he answered before, opened to change it, is answered in place as before, with Next pair', async () => {
  const { env, raw } = testDb();
  const [p1] = await seed(env, raw, 3);
  await tap(env, p1!, { answer: 'same' });                        // from a page before the stack: no place in it
  const opened = main(await page(env, `/same/${p1}`));
  assert.deepEqual(attrs(opened), { pair: String(p1), n: '', url: `/same/${p1}` });
  assert.equal(countOf(opened), null, 'not one of the pairs that wait');
  assert.doesNotMatch(opened, /name="n"/);
  const changed = await reply(await tap(env, p1!, { answer: 'different' }));
  assert.deepEqual(attrs(changed), { pair: String(p1), n: '', url: `/same/${p1}` }, 'it stays');
  assert.equal(lineOf(changed), '<b>Kept as two homes.</b> Not asked again.');
  assert.ok(undoOf(changed), 'with its Undo, as before');
  assert.match(changed, /<p class="next"><a class="link" href="\/same">Next pair<\/a><\/p>/);
  assert.match(changed, /<section class="askbar done" id="pair-\d+" aria-label="Your answer">/);
});

test('quick taps: a second tap on an answer already given adds no click and shows the same next pair; the same tap sent again is kept once', async () => {
  const { env, raw } = testDb();
  const [p1, p2, p3] = await seed(env, raw, 3);
  const first = await reply(await tap(env, p1!, { answer: 'same', n: '1' }, true, 'quick-00000001'));
  const second = await reply(await tap(env, p1!, { answer: 'same', n: '1' }, true, 'quick-00000002'));
  const retry = await reply(await tap(env, p1!, { answer: 'same', n: '1' }, true, 'quick-00000001'));
  for (const r of [first, second, retry]) {
    assert.deepEqual(attrs(r), { pair: String(p2), n: '2', url: `/same/${p2}?n=2` });
    assert.equal(lineOf(r), '<b>Joined.</b> Pair 1 is one home now.');
    assert.equal(hidden(undoOf(r)![2]!, 'undoes'), String(lastClick(raw, p1!)));
  }
  await reply(await tap(env, p2!, { answer: 'different', n: '2' }));
  await reply(await tap(env, p3!, { answer: 'later', n: '3' }));
  assert.deepEqual(answers(raw), [[p1, 'same'], [p2, 'different'], [p3, 'later']], 'one click for each pair, in order');
});

test('the page script follows an answer in place: the address, the new pair\'s heading, the line he hears, motion only when he allows it', async () => {
  const { env, raw } = testDb();
  await seed(env, raw, 2);
  const whole = await page(env, '/same');
  const js = /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(whole)![1]!;
  // The live script tells the page when it put a part in place, before it notes where the window
  // is: a pair that comes in place at the top holds a second tap of the same thumb all the same.
  assert.match(js, /dispatchEvent\(new Event\('swapped',\{bubbles:true\}\)\);redrawn\[id\]\.sx=scrollX;redrawn\[id\]\.sy=scrollY;/);
  assert.match(js, /addEventListener\('swapped'/);
  assert.match(js, /history\.replaceState\([^)]*dataset\.url/);
  assert.match(js, /querySelector\('h1'\)/);
  assert.match(js, /\.focus\(\{preventScroll:true\}\)/);
  assert.match(js, /if\(!first&&t\)document\.dispatchEvent\(new CustomEvent\('say',\{detail:t\}\)\)/);
  assert.match(js, /prefers-reduced-motion: reduce/);
  const css = /<style>([\s\S]*?)<\/style>/.exec(whole)![1]!;
  assert.match(css, /@keyframes stackin/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[^}]*\.stack\.moved[^{]*\{animation:none/);
});

test('the stack costs what a pair cost before: an answer, its Undo and the page each stay well under the calls a request may make', async () => {
  const made = testDb();
  const { env, raw } = made;
  const [p1, p2] = await seed(env, raw, 3);
  const cost = async (what: () => Promise<Response>, ok = [200]) => {
    made.calls();
    const res = await what();
    assert.ok(ok.includes(res.status), `${res.status}`);
    return made.calls();
  };
  const spent: Record<string, number> = {};
  const cookie = await session(env);
  spent['page: the stack'] = await cost(() => browse(env, '/same', { headers: { cookie } }));
  spent['tap: Same home, in the stack'] = await cost(() => tap(env, p1!, { answer: 'same', n: '1' }));
  spent['tap: Undo of it, in the stack'] = await cost(() => tap(env, p1!, { answer: 'undo', undoes: String(lastClick(raw, p1!)), n: '1' }));
  spent['tap: Two homes, in the stack, without script'] = await cost(() => tap(env, p1!, { answer: 'different', n: '1' }, false), [303]);
  spent['page: the next pair, after a plain answer'] = await cost(() => browse(env, `/same?n=2&after=${p1}`, { headers: { cookie } }));
  spent['tap: the last pairs, to nothing left'] = await cost(() => tap(env, p2!, { answer: 'later', n: '2' }));
  if (process.env.SHOW_BUDGET) console.log(Object.entries(spent).map(([what, calls]) => `${String(calls).padStart(4)}  ${what}`).join('\n'));
  // budget.test.ts holds his pages and taps under 20 calls; a pair's page and an answer cost about half that.
  for (const [what, calls] of Object.entries(spent)) assert.ok(calls <= 12, `${what}: ${calls} calls`);
});
