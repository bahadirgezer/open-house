// A push opens a decision. A home's first screen: a shorter strip of
// photos; the place and the price on one line, the facts on the next; what the judges called it
// with its score, their sentence and the red flags; his two answers right under them; then where
// it ranks among his homes. Teaching, notes, the ads, the numbers and the history follow. When
// the answers are out of view, a compact bar with the same two answers waits above the tab bar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, setStep, testDb } from '../lib/testdb.ts';
import { CSS } from '../lib/style.ts';

const NOW = Date.now();
const H = 3_600_000;
const DAY = 24 * H;
type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const at = (page: string, needle: string | RegExp) => {
  const i = typeof needle === 'string' ? page.indexOf(needle) : page.search(needle);
  assert.ok(i >= 0, `the page has ${needle}`);
  return i;
};
const script = (page: string) => /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(page)![1]!;

const known = (score: number, note: string | null = null) => ({ score, basis: 'facts', note });
const FIT = { location: known(3, '2.4 km by bike to Mechelen station'), space: known(3), light: known(4), energy: known(3), condition: known(3), outdoor: known(2), price: known(3) };

interface Home {
  tier?: string; score?: number; why?: string; photos?: string[]; epc?: string | null; mine?: string | null; seen?: number;
  red_flags?: string[]; tradeoffs?: string[]; unknowns?: string[]; street?: string | null;
}
function home(raw: DatabaseSync, id: string, o: Home = {}) {
  const seen = o.seen ?? NOW - 10 * DAY;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2801', ?, ?, 'apartment', 2, 379000, 92, 'for_sale', ?, ?)`)
    .run(id, o.street === undefined ? 'Teststraat' : o.street, o.street === null ? null : id.slice(2), seen, seen);
  if (o.mine) setStep(raw, id, o.mine);
  const data: Record<string, unknown> = { photos: o.photos ?? [] };
  if (o.epc) data.epc_label = o.epc;
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', 379000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, JSON.stringify(data), seen, seen);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, tradeoffs, unknowns, red_flags, input_hash, judge_version, models, fit)
               VALUES (?, ?, 'r_0', ?, 'final', ?, ?, ?, ?, ?, ?, ?, 'jv', 't', ?)`)
    .run(`${id}:r_0:final`, id, seen, o.tier ?? 'opportunity', o.score ?? 81, o.why ?? `why ${id}`, JSON.stringify(o.tradeoffs ?? []),
      JSON.stringify(o.unknowns ?? []), JSON.stringify(o.red_flags ?? []), INPUT.hash, JSON.stringify(FIT));
}
const SENTENCE = 'Confirmed: lift and storage room, 2.4 km by bike to Mechelen station, EPC B, over a small square.';
const PHOTOS = ['https://img.example/1.jpg', 'https://img.example/2.jpg', 'https://img.example/3.jpg'];

function opportunity(raw: DatabaseSync) {
  home(raw, 'p_a', { why: SENTENCE, photos: PHOTOS, epc: 'B', red_flags: ['Service charges not stated', 'Second bedroom about 7 m²'],
    tradeoffs: ['Small terrace'], unknowns: ['Age of the roof?'] });
  for (const [id, score] of [['p_b', 60], ['p_c', 70], ['p_d', 90]] as const) home(raw, id, { tier: 'maybe', score });
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new) VALUES ('p_a', 'site-a:p_a', ?, 'new', '379000')`).run(NOW - 10 * DAY);
}

test('a home’s page puts the decision first: strip, place and price, facts, what the judges said, his answers, where it ranks; the rest after', async () => {
  const { env, raw } = testDb();
  opportunity(raw);
  const page = await html(env, '/p/p_a');
  const order = [
    at(page, '<div class="hero" id="top">'),
    at(page, /<div class="idl"><h1 lang="nl">Teststraat a<\/h1><span class="big">€ 379\.000<\/span><\/div>/),
    at(page, /<p class="sub1"><span class="sub">2801 Heffen, apartment, 2 bedrooms, 92 m², EPC B<\/span><\/p>/),
    at(page, /<p class="tierline"><span class="t opportunity">Opportunity<\/span><span>81 of 100 from your judge, /),
    at(page, `<p class="say">${SENTENCE}</p>`),
    at(page, 'Service charges not stated'),
    at(page, '<form class="ans"'),
    at(page, /<p class="cap rank">Higher than 2 of your 3 other homes\.<\/p>/),
    at(page, '<h3>You give up</h3>'),
    at(page, '<ul class="mkr">'),
    at(page, '<div class="nt">'),
    at(page, '<section class="adsec"'),
    at(page, '<h2>The numbers</h2>'),
    at(page, '<h2>History</h2>'),
  ];
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'in this order');
  assert.ok(!page.includes('class="thumbs"'), 'the strip shows the next photos itself');
  assert.ok(!page.includes('class="sub2"'));
});

test('the red flags sit in the verdict under the sentence, named for a screen reader; what he gives up and what to ask stay under the answer', async () => {
  const { env, raw } = testDb();
  opportunity(raw);
  const decide = (await html(env, '/p/p_a')).split('id="decide-p_a"')[1]!.split('<form class="ans"')[0]!;
  assert.match(decide, new RegExp(`<p class="say">${SENTENCE}</p><a class="gd" href="/guidance">What your judge looks for<svg [^>]*><path [^>]*/></svg></a><h3 class="vh">Watch out</h3><ul class="tags"><li class="tag r"><i aria-hidden="true">!</i>Service charges not stated</li><li class="tag r"><i aria-hidden="true">!</i>Second bedroom about 7 m²</li></ul>\\s*$`));
  const page = await html(env, '/p/p_a');
  const reasons = page.split('<div class="reasons">')[1]!.split('<div class="mk">')[0]!;
  assert.ok(!reasons.includes('Watch out') && !reasons.includes('Service charges'), 'said once, above the answers');
  assert.match(reasons, /<h3>You give up<\/h3>[\s\S]*Small terrace[\s\S]*<h3>Ask the agent<\/h3>[\s\S]*Age of the roof\?/);
  // A tap redraws the panel: it is drawn the same way.
  const body = new FormData();
  for (const [k, v] of Object.entries({ thumb: '1', verdict_id: 'p_a:r_0:final', home: 'p_a', tap: 't-00000001' })) body.set(k, v);
  const part = await (await as(env, '/p/p_a/react', { method: 'POST', body, headers: { 'x-live': '1', 'sec-fetch-site': 'same-origin' } })).text();
  assert.ok(at(part, '<h3 class="vh">Watch out</h3>') < at(part, '<form class="ans"') && at(part, '<form class="ans"') < at(part, '<p class="cap rank">'));
});

test('the score’s drawing moves to The numbers, with what it is set against; the panel says it in words', async () => {
  const { env, raw } = testDb();
  opportunity(raw);
  const page = await html(env, '/p/p_a');
  const panel = page.split('id="decide-p_a"')[1]!.split('</section>')[0]!;
  assert.ok(!panel.includes('<svg class="score'), 'no drawing on the first screen');
  const nums = page.split('<h2>The numbers</h2>')[1]!.split('<h2>Details</h2>')[0]!;
  assert.match(nums, /^<div class="nums"><div class="inst"><p class="l"><span>Score<\/span><b>81 of 100<\/b><\/p><svg class="score[^"]*"[^>]*aria-hidden="true">[\s\S]*?<\/svg><p class="cap">Against your 3 other homes<\/p><\/div>/);
});

test('a compact bar with the same two answers waits, hidden, outside the panel; it says what the answer says', async () => {
  const { env, raw } = testDb();
  opportunity(raw);
  let page = await html(env, '/p/p_a');
  const bar = /<div class="ansbar" role="group" aria-label="Your answer" hidden><div class="ans"><button type="button" data-v="-1" aria-pressed="false">Not for me<\/button><button type="button" data-v="1" aria-pressed="false">Worth a visit<\/button><\/div><\/div><\/article>/;
  assert.match(page, bar, 'the last thing in the home, hidden until the script shows it');
  assert.ok(at(page, '<div class="ansbar"') > at(page, '<h2>History</h2>'));
  raw.prepare(`INSERT INTO reactions (property_id, at, thumb, verdict_id) VALUES ('p_a', ?, 1, 'p_a:r_0:final')`).run(NOW - 2 * DAY);
  page = await html(env, '/p/p_a');
  assert.match(page, /<div class="ansbar"[^>]*><div class="ans"><button type="button" data-v="-1" aria-pressed="false">Not for me<\/button><button type="button" data-v="1" aria-pressed="true" class="on">Worth a visit<\/button><\/div><\/div>/);
  // A tap redraws the panel alone: the bar is not in it, and stays the one bar.
  const body = new FormData();
  for (const [k, v] of Object.entries({ thumb: '-1', verdict_id: 'p_a:r_0:final', home: 'p_a', tap: 't-00000002' })) body.set(k, v);
  const part = await (await as(env, '/p/p_a/react', { method: 'POST', body, headers: { 'x-live': '1', 'sec-fetch-site': 'same-origin' } })).text();
  assert.ok(!part.includes('ansbar'));
  // Beside a list and on the screen that teaches it his taste, the same bar.
  assert.match(await html(env, '/?p=p_a'), /<div class="ansbar"/);
  assert.match(await html(env, '/taste'), /<div class="ansbar"/);
});

test('the bar’s script: it watches the inline answers, the tab bar left out; a tap on it is a tap on them; it shows what they show', async () => {
  const { env, raw } = testDb();
  opportunity(raw);
  const js = script(await html(env, '/p/p_a'));
  const bar = js.slice(js.indexOf('.ansbar'));
  assert.match(bar, /new IntersectionObserver\(/, 'appears and goes as the inline answers leave and come back');
  assert.match(bar, /rootMargin:'0px 0px -'\+/, 'the tab bar is not the screen');
  assert.match(bar, /\.click\(\)/, 'a tap on the bar is the very tap on the inline answer: one form, one state');
  assert.match(bar, /new MutationObserver\(/, 'it follows the inline answers, also when a save redraws them');
  assert.match(bar, /aria-pressed/);
  assert.match(bar, /\.focus\(/, 'focus is not lost when it goes');
  assert.ok(!/fetch\(/.test(bar), 'it saves nothing itself');
});

test('the bar sits above the tab bar inside the safe areas, gently, and still without motion when he asks for none', () => {
  const rule = /\.ansbar\{([^}]*)\}/.exec(CSS)?.[1] ?? '';
  assert.match(rule, /position:sticky/);
  assert.match(rule, /bottom:var\(--tabs\)/);
  assert.match(rule, /env\(safe-area-inset-left\)/);
  assert.match(rule, /env\(safe-area-inset-right\)/);
  assert.match(CSS, /\.ansbar\[hidden\]\{display:none\}/);
  assert.match(CSS, /@media \(prefers-reduced-motion:no-preference\)\{\.ansbar\{animation:/, 'it slides in only for one who has not asked for less motion');
  assert.match(CSS, /\.ansbar button\.wait\{/, 'on its way, as on the inline answer');
  assert.match(CSS, /\.ansbar button\.unsent\{/, 'not saved, as on the inline answer');
  assert.match(CSS, /@media \(min-width:960px\)\{[^@]*\.ansbar\{bottom:0/, 'on a desktop, at the foot of the home');
});

test('the strip: on a phone, photos 150 px tall side by side, each opening the viewer; on a desktop the gallery stays', async () => {
  const { env, raw } = testDb();
  opportunity(raw);
  const page = await html(env, '/p/p_a');
  assert.match(page, /<div class="hero" id="top"><a href="#ph-1" aria-label="Photo 1 of 3, full screen"><img src="https:\/\/img\.example\/1\.jpg"[^>]*loading="eager"[^>]*><span class="count">1 \/ 3<\/span><\/a>/);
  assert.match(CSS, /\.hero>a\{[^}]*width:200px[^}]*height:150px/, 'a shorter strip');
  assert.match(CSS, /@media \(min-width:960px\)\{[^@]*\.hero\{display:grid/, 'the desktop’s gallery');
});

test('the facts line says the energy label when one is known, and nothing about it when none is', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_x', { epc: null, street: null });
  const page = await html(env, '/p/p_x');
  assert.match(page, /<div class="idl"><h1>2801 Heffen<\/h1><span class="big">€ 379\.000<\/span><\/div><p class="sub1"><span class="sub">apartment, 2 bedrooms, 92 m²<\/span><\/p>/);
});
