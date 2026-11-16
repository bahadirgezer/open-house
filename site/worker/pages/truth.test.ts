// The pages' figures, held to the truth: what they once drew or said that was not so about a
// home, each case seeded, and each the way it must read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, setStep, testDb } from '../lib/testdb.ts';
import { lastSevenDays } from '../lib/draw.ts';

const NOW = Date.now();
const H = 3_600_000;
const DAY = 24 * H;
type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
/** What the page shows, without its styles, its script and every aria-label: what he reads. */
const shown = (page: string) => page.replace(/<style>[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/aria-label="[^"]*"/g, '');
const labelOf = (page: string, cls: string) => new RegExp(`<svg class="${cls}[^"]*"[^>]*aria-label="([^"]*)"`).exec(page)?.[1] ?? null;
/** The score, at the top of the verdict, and where it sits among his other homes, said under its line. */
const scoreSaid = (page: string) => [/<p class="tierline">.*?<span>(\d+ of 100) from your judge,/.exec(page)?.[1] ?? null, /<p class="cap rank">([^<]*)<\/p>/.exec(page)?.[1] ?? null];

const known = (score: number, basis: string, note: string | null = null) => ({ score, basis, note });
const UNKNOWN = { score: null, basis: null, note: null };
const FULL = {
  location: known(3, 'facts'), space: known(3, 'facts'), light: known(4, 'photos'), energy: known(3, 'facts'),
  condition: known(4, 'photos'), outdoor: known(3, 'text'), price: known(3, 'facts'),
};

interface Home {
  tier?: string | null; score?: number; fit?: unknown; postcode?: string; street?: string; price?: number | string | null; living?: number | null;
  lat?: number | null; lon?: number | null; epc?: string | null; kwh?: number | null; status?: string; mine?: string | null; seen?: number;
  photos?: string[]; tradeoffs?: string[]; merged?: string;
}
function home(raw: DatabaseSync, id: string, o: Home = {}) {
  const at = o.seen ?? NOW - 10 * DAY;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, price, living_m2, lat, lon, main_photo, status, merged_into, first_seen, last_seen)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, o.postcode ?? '2800', o.street ?? 'Teststraat', id.slice(2), o.price === undefined ? 400000 : o.price, o.living === undefined ? 100 : o.living,
      o.lat ?? null, o.lon ?? null, o.photos?.[0] ?? null, o.status ?? 'for_sale', o.merged ?? null, at, at);
  if (o.mine) setStep(raw, id, o.mine);
  const data: Record<string, unknown> = { photos: o.photos ?? [] };
  if (o.epc) data.epc_label = o.epc;
  if (o.kwh !== undefined && o.kwh !== null) data.epc_kwh = o.kwh;
  const gone = o.status === 'gone' ? 1 : 0;   // a gone home's ad is gone too: one with a live ad is listed again
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen, gone, missed_runs)
               VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', 400000, ?, ?, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, JSON.stringify(data), at, at, gone, 3 * gone);
  if (o.tier === null) return;
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, tradeoffs, unknowns, red_flags, input_hash, judge_version, models, fit)
               VALUES (?, ?, 'r_0', ?, 'final', ?, ?, ?, ?, '[]', '[]', ?, 'jv', 't', ?)`)
    .run(`${id}:r_0:final`, id, at, o.tier ?? 'opportunity', o.score ?? 70, `why ${id}`, JSON.stringify(o.tradeoffs ?? []), INPUT.hash,
      o.fit === undefined ? null : JSON.stringify(o.fit));
}
const priceEvent = (raw: DatabaseSync, id: string, key: string, from: string, to: string, at: number) =>
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new) VALUES (?, ?, ?, 'price', ?, ?)`).run(id, key, at, from, to);
const run = (raw: DatabaseSync, id: string, at: number, status: string) =>
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, ?)`).run(id, at, status === 'running' ? null : at + 60_000, status);

// ---------------------------------------------------------------- 1. the price history

test('a home on two portals: each portal says its own change, and no line chains one portal to the other', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { price: 390000 });
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
               VALUES ('site-e:p_a', 'p_a', 'site-e', 'z', 'https://z/a', '{}', 'h', 'r', 395000, 1000, 1000)`).run();
  priceEvent(raw, 'p_a', 'site-a:p_a', '400000', '390000', Date.UTC(2026, 10, 11, 12));
  priceEvent(raw, 'p_a', 'site-e:p_a', '405000', '395000', Date.UTC(2026, 10, 13, 12));
  const page = await html(env, '/p/p_a');
  assert.ok(!page.includes('class="line"'), 'no line across two portals');
  assert.ok(!page.includes('+5.000') && !/\+\d/.test(shown(page).replace(/\d\+/g, '')), 'nothing rose');
  assert.match(shown(page), /Site A: € 400\.000 to € 390\.000 on 11 Nov\. Site E: € 405\.000 to € 395\.000 on 13 Nov\./);
});

test('one portal with two changes still draws its line', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { price: 380000 });
  priceEvent(raw, 'p_a', 'site-a:p_a', '400000', '390000', NOW - 3 * DAY);
  priceEvent(raw, 'p_a', 'site-a:p_a', '390000', '380000', NOW - DAY);
  const page = await html(env, '/p/p_a');
  assert.match(page, /class="line"/);
  assert.match(page, /aria-label="Listed at € 400\.000 on [^"]+, € 390\.000 from [^"]+, € 380\.000 from [^"]+\. Now € 380\.000\."/);
});

// ---------------------------------------------------------------- 2 and 3. the score among his homes

test('his other homes are the ones on his list: not gone, not passed, not merged away, not turned down', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { score: 88 });
  home(raw, 'p_b', { tier: 'maybe', score: 64 });
  home(raw, 'p_gone', { tier: 'maybe', score: 90, status: 'gone' });
  home(raw, 'p_pass', { tier: 'maybe', score: 91, mine: 'passed' });
  home(raw, 'p_merged', { tier: 'maybe', score: 92, merged: 'p_b' });
  home(raw, 'p_down', { tier: 'maybe', score: 93 });
  raw.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_down', ?, -1)`).run(NOW);
  assert.deepEqual(scoreSaid(await html(env, '/p/p_a')), ['88 of 100', 'Higher than 1 of your 1 other home.']);
});

test('with many homes the score line draws their spread, and says one true sentence, never a list', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { score: 50 });
  for (let i = 0; i < 100; i++) home(raw, `p_o${i}`, { tier: 'maybe', score: i });
  const page = await html(env, '/p/p_a');
  assert.deepEqual(scoreSaid(page), ['50 of 100', 'Higher than 50 of your 100 other homes, the same as 1.']);
  const svg = page.split('<svg class="score')[1]!.split('</svg>')[0]!;
  assert.ok((svg.match(/class="bk"/g) ?? []).length <= 20, 'buckets, not a hundred marks');
  assert.ok(!svg.includes('class="tk"'));
});

test('a few homes: a mark each; a score of 0 and of 100 among equal scores still read true', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { score: 100 });
  home(raw, 'p_b', { tier: 'maybe', score: 100 });
  home(raw, 'p_c', { tier: 'maybe', score: 100 });
  let page = await html(env, '/p/p_a');
  assert.deepEqual(scoreSaid(page), ['100 of 100', 'Higher than 0 of your 2 other homes, the same as 2.']);
  assert.equal((page.split('<svg class="score')[1]!.split('</svg>')[0]!.match(/class="tk"/g) ?? []).length, 2);
  raw.exec(`UPDATE verdicts SET score = 0`);
  page = await html(env, '/p/p_a');
  assert.deepEqual(scoreSaid(page), ['0 of 100', 'Higher than 0 of your 2 other homes, the same as 2.']);
  assert.ok(!/NaN|Infinity/.test(page));
});

// ---------------------------------------------------------------- 4. price per m², without every home

test('price per m² past thirty homes draws counts, not a tick each, and still says which and how many', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { postcode: '2801', price: 300000 });
  for (let i = 0; i < 50; i++) home(raw, `p_t${i}`, { postcode: '2801', price: 250000 + i * 2000 });
  const page = await html(env, '/p/p_a');
  const svg = /<svg class="strip"[^>]*aria-label="€ 3\.000 per m², against[\s\S]*?<\/svg>/.exec(page)?.[0] ?? '';
  assert.ok(svg, 'the strip is there');
  assert.ok(!svg.includes('class="tk"'), 'no tick per home');
  assert.ok(svg.includes('class="bk"'), 'buckets');
  assert.match(shown(page), /Against 50 homes in 2801 Heffen/);
  assert.match(page, /aria-label="€ 3\.000 per m², against € 2\.500 to € 3\.480 for 50 homes in 2801 Heffen\."/);
});

test('an absurd price draws no price per m² and no Infinity anywhere; a negative one neither', async () => {
  const { env, raw } = testDb();
  for (let i = 0; i < 6; i++) home(raw, `p_t${i}`, { price: 300000 });
  home(raw, 'p_inf', { price: '1e400' });
  home(raw, 'p_neg', { price: -5 });
  for (const id of ['p_inf', 'p_neg', 'p_t0']) {
    const page = await html(env, `/p/${id}`);
    assert.ok(!/Infinity|NaN|-€|€ -/.test(page), id);
  }
  assert.ok(!(await html(env, '/p/p_inf')).includes('per m², against'));
  assert.match(await html(env, '/p/p_t0'), /for 6 homes among all homes seen|for 5 homes in 2800 Mechelen/);
});

// ---------------------------------------------------------------- 5. energy said and shown alike

test('a known energy use without a label is shown, not only spoken', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { epc: null, kwh: 336 });
  const page = await html(env, '/p/p_a');
  assert.match(shown(page), /336 kWh\/m², no label on file/);
  assert.match(page, /aria-label="No EPC label on file; the listing gives 336 kWh per m² a year\."/);
});

// ---------------------------------------------------------------- 6 and 8. side by side

test('side by side follows a merge on either id, and two ids that became one home go to its page', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b');
  home(raw, 'p_old', { merged: 'p_b' });
  let res = await as(env, '/compare?a=p_a&b=p_old');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/compare?a=p_a&b=p_b');
  res = await as(env, '/compare?a=p_old&b=p_a');
  assert.equal(res.headers.get('location'), '/compare?a=p_b&b=p_a');
  res = await as(env, '/compare?a=p_b&b=p_old');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/p/p_b');
});

test('side by side and the home card escape a hostile street, postcode and tag', async () => {
  const { env, raw } = testDb();
  const evil = '<img src=x onerror=alert(1)>';
  home(raw, 'p_a', { street: evil, postcode: '<b>9</b>', mine: 'watching', fit: FULL, tradeoffs: [evil], seen: NOW - H });
  home(raw, 'p_b', { street: '"><script>alert(2)</script>', mine: 'watching' });
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new) VALUES ('p_a', '', ?, 'new', '400000')`).run(NOW - H);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 48 * H));
  for (const path of ['/compare?a=p_a&b=p_b', '/', '/p/p_a']) {
    const page = await html(env, path);
    assert.ok(!page.includes('<img src=x') && !page.includes('<script>alert(2)') && !page.includes('<b>9</b>'), path);
  }
  assert.match(await html(env, '/'), /<li class="row[^"]*"><a href="\/\?p=p_a"[^>]*>[\s\S]*?&lt;img src=x onerror=alert\(1\)&gt;/, 'its row under New');
});

// ---------------------------------------------------------------- 7 and 10. the week of runs

test('the week counts finished, failed and still-running runs apart, and draws them apart', async () => {
  const { env, raw } = testDb();
  run(raw, 'r_1', NOW - 30 * H, 'done');
  run(raw, 'r_2', NOW - H, 'running');
  home(raw, 'p_a');
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 48 * H));
  let page = await html(env, '/');
  const words = labelOf(page, 'week')!;
  assert.ok(!words.includes('all finished'), words);
  assert.match(words, /1 finished, 1 still running/);
  assert.match(page, /<circle [^>]*class="ok"\/>/);
  assert.match(page, /class="run"/);
  run(raw, 'r_3', NOW - 2 * H, 'failed');
  page = await html(env, '/');
  assert.match(labelOf(page, 'week')!, /1 finished, 1 failed, 1 still running/);
  assert.match(page, /<path [^>]*class="bad"\/>/, 'a failed run is a cross, not only a colour');
});

test('a busy day shows its count beyond three dots, and the newest days are never lost', async () => {
  const { env, raw } = testDb();
  // Each group inside one Brussels day whatever the time is now: seventy from noon five days ago,
  // and five today that are not in the future. Counted back from now, they straddle midnight for
  // the first hour of every day.
  const days = lastSevenDays(NOW);
  for (let i = 0; i < 70; i++) run(raw, `r_old${i}`, days[1]![0] + 12 * H + i * 60_000, 'done');
  for (let i = 0; i < 5; i++) run(raw, `r_new${i}`, Math.max(days[6]![0], NOW - i * 1000), 'done');
  home(raw, 'p_a');
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 48 * H));
  const page = await html(env, '/');
  assert.equal(labelOf(page, 'week'), '75 runs in the last seven days, all finished.');
  const svg = page.split('<svg class="week"')[1]!.split('</svg>')[0]!;
  assert.ok(![...svg.matchAll(/cy="(-?[\d.]+)"/g)].some((m) => Number(m[1]) < 4), 'every dot on the canvas');
  assert.match(svg, />5<\/text>/);
  assert.match(svg, />70<\/text>/);
});

// ---------------------------------------------------------------- 9. absurd places and prices

test('coordinates far from both cities draw no distance; a zero or empty price is no point on the line', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { lat: 0, lon: 0 });
  home(raw, 'p_b', { lat: 51.2194, lon: 4.4025 });   // in Antwerp, 1.3 km from its station, measured
  // No km anywhere for it: no line under the price, How far says why, and the panel's line,
  // though past every limit by that pin, says none; only the line whose point it is names how far it is put.
  const far = (await html(env, '/p/p_a')).replace(/<p class="odd">[^]*?<\/p>/, '').replace(/<style>[^]*?<\/style>/g, '');
  assert.ok(!/\d km(?! limit)/.test(far) && !far.includes('class="near"'), 'no km said, but the limit\'s');
  assert.match(far, /Not in your search: far from Flanders and Brussels, farther than Station’s 5 km limit\./);
  assert.ok(far.includes('The home is far from Flanders and Brussels, so no distances.'));
  assert.match(await html(env, '/p/p_b'), /in a straight line/);
  home(raw, 'p_c', { price: 390000 });
  priceEvent(raw, 'p_c', 'site-a:p_c', '0', '400000', NOW - 3 * DAY);
  priceEvent(raw, 'p_c', 'site-a:p_c', '400000', '', NOW - 2 * DAY);
  priceEvent(raw, 'p_c', 'site-a:p_c', '400000', '390000', NOW - DAY);
  const page = await html(env, '/p/p_c');
  assert.ok(!/€ 0\b/.test(page), 'no € 0');
  assert.match(page, /aria-label="Listed at € 400\.000 on [^"]+, € 390\.000 from [^"]+\. Now € 390\.000\."/);
});

// ---------------------------------------------------------------- 0 is not unknown

test('a score of 0 and an unknown differ in what is drawn and in what is said', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a', { fit: { ...FULL, price: known(0, 'facts', 'Far over budget'), light: UNKNOWN } });
  const page = await html(env, '/p/p_a');
  const row = (k: string) => page.split(`<span class="k">${k}</span>`)[1]!.split('</li>')[0]!;
  assert.equal((row('Price').match(/class="off"/g) ?? []).length, 4, 'zero: four empty steps');
  assert.equal((row('Light').match(/class="q"/g) ?? []).length, 4, 'unknown: four dashed');
  assert.match(row('Price'), /<span class="vh">0 of 4\. <\/span><span class="n">Far over budget<\/span>/);
  assert.match(row('Light'), /<span class="vh">not known\. <\/span><span class="n q">Not in the ad<\/span>/);
});
