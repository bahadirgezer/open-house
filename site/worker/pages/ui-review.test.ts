// Small things that make the site easy to use, each as he meets it.
// M1 the judges' sentence, M2 new since he looked, M3 his shortlist first, S1 one quiet line for
// the sources, S2 the reasons above the rows, S3 the station first, S4 targets and faint text,
// S5 the score in words, S6 one number style and plain names, C1 to C4 the rest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, OWNER_STATIONS, session, setStep, testDb } from '../lib/testdb.ts';
import { CSS } from '../lib/style.ts';
import { PLACE_CSS } from '../lib/place-style.ts';
import { SAME_CSS } from '../lib/same-style.ts';
import { kmWords } from '../lib/draw.ts';
import { nearestStation } from '../lib/places.ts';
import { claimOpportunities, sourceReport } from '../push.ts';
import { readLine } from './search.ts';
import { OWNER_HUNT } from '../people.ts';

const NOW = Date.now();
const H = 3_600_000;
const DAY = 24 * H;
type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
/** What he reads: the page without its script, styles and tags. */
const words = (page: string) => page.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&#39;|&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const at = (page: string, needle: string | RegExp) => {
  const i = typeof needle === 'string' ? page.indexOf(needle) : page.search(needle);
  assert.ok(i >= 0, `the page has ${needle}`);
  return i;
};

const known = (score: number, note: string | null = null) => ({ score, basis: 'facts', note });
const FIT = { location: known(3, '3.8 km to Berchem'), space: known(3), light: known(4), energy: known(1), condition: known(3), outdoor: known(2), price: known(3) };

interface Home {
  tier?: string | null; score?: number; why?: string; fit?: unknown; postcode?: string; street?: string | null; price?: number | null; living?: number | null;
  beds?: number | null; lat?: number | null; lon?: number | null; epc?: string | null; seen?: number; judged?: number; mine?: string | null; status?: string;
  tradeoffs?: string[]; unknowns?: string[]; red_flags?: string[]; run?: string;
}
function home(raw: DatabaseSync, id: string, o: Home = {}) {
  const seen = o.seen ?? NOW - 10 * DAY;
  const run = o.run ?? 'r_0';
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', 1000, 1000, 'done')`).run(run);
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, lat, lon, status, first_seen, last_seen)
               VALUES (?, ?, ?, ?, 'apartment', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, o.postcode ?? '2800', o.street === undefined ? 'Teststraat' : o.street, o.street === null ? null : id.slice(2), o.beds === undefined ? 2 : o.beds,
      o.price === undefined ? 400000 : o.price, o.living === undefined ? 95 : o.living, o.lat ?? null, o.lon ?? null, o.status ?? 'for_sale', seen, seen);
  if (o.mine) setStep(raw, id, o.mine);
  const data: Record<string, unknown> = { photos: [] };
  if (o.epc) data.epc_label = o.epc;
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, ?, 'h', 'r', 400000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, JSON.stringify(data), seen, seen);
  if (o.tier === null) return;
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, tradeoffs, unknowns, red_flags, input_hash, judge_version, models, fit)
               VALUES (?, ?, ?, ?, 'final', ?, ?, ?, ?, ?, ?, ?, 'jv', 't', ?)`)
    .run(`${id}:${run}:final`, id, run, o.judged ?? seen, o.tier ?? 'opportunity', o.score ?? 76, o.why ?? `why ${id}`, JSON.stringify(o.tradeoffs ?? []),
      JSON.stringify(o.unknowns ?? []), JSON.stringify(o.red_flags ?? []), INPUT.hash, o.fit === undefined ? null : JSON.stringify(o.fit));
}
const pushed = (raw: DatabaseSync, id: string, when: number) => raw.prepare(
  `INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'pushed', ?)`).run(id, when, when, `/p/${id}?via=push`);
const looked = (raw: DatabaseSync, when: number) => raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(when));

// ---------------------------------------------------------------- M1: the judges' sentence

test('M1: a home with a fit says the judges’ sentence under its price, above the answer, and keeps the score drawn', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { fit: FIT, why: 'Confirmed: 3-bed 108 m² in Deurne, 3.8 km to Berchem, garage' });
  home(raw, 'p_b', { tier: 'maybe', score: 50, fit: FIT });
  const page = await html(env, '/p/p_a');
  const say = at(page, '<p class="say">Confirmed: 3-bed 108 m² in Deurne, 3.8 km to Berchem, garage</p>');
  assert.ok(at(page, 'class="big"') < say, 'under the price');
  assert.ok(say < at(page, '<form class="ans"'), 'above the two answers');
  assert.ok(at(page, '<p class="tierline">') < say, 'in the verdict, under its word and score');
  assert.ok(say < at(page, /<svg class="score/), 'the score is still drawn, under the sentence');
  // A tap redraws the panel: the sentence stays.
  const body = new FormData();
  for (const [k, v] of Object.entries({ thumb: '1', verdict_id: 'p_a:r_0:final', home: 'p_a', tap: 't-00000001' })) body.set(k, v);
  const part = await (await as(env, '/p/p_a/react', { method: 'POST', body, headers: { 'x-live': '1', 'sec-fetch-site': 'same-origin' } })).text();
  assert.match(part, /<p class="say">Confirmed: 3-bed 108 m² in Deurne/);
});

test('M1: each row gives one line that sets it apart, the judges’ standout, never the sentence', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { fit: FIT, why: 'Bright corner flat near the ring', seen: NOW - H });
  raw.exec(`UPDATE verdicts SET raw = '{"standout":"Bright corner flat"}' WHERE property_id = 'p_a'`);
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new, ingested_at) VALUES ('p_a', '', ?, 'new', '400000', ?)`).run(NOW - H, NOW - H);
  home(raw, 'p_b', { fit: FIT, why: 'Quiet street, small garden', score: 70 });
  looked(raw, NOW - 2 * DAY);
  const homeScreen = await html(env, '/');
  const rowOf = (id: string) => new RegExp(`<li class="row[^"]*"><a href="/\\?p=${id}"[\\s\\S]*?</li>`).exec(homeScreen)![0];
  // Today: no card at the top; a new home is a row of New, with its line like any row.
  assert.match(rowOf('p_a'), /<span class="stand">Bright corner flat<\/span>/, 'a new row: its standout');
  assert.ok(!rowOf('p_b').includes('class="stand"'), 'no standout and no note in its fit: no line, never an empty one');
  const list = homeScreen.split('<section class="list"')[1]!.split('</section>')[0]!;
  assert.ok(!list.includes('Bright corner flat near the ring') && !list.includes('Quiet street, small garden'), 'the sentence is on the home’s page, not in the list');
  assert.match(await html(env, '/all'), /<span class="stand">Bright corner flat<\/span>/, 'on All homes too');
  assert.match(await html(env, '/p/p_b'), /Quiet street, small garden/, 'and the page keeps it');
});

// ---------------------------------------------------------------- M2: unread since he last looked

test('M2: a home that became an opportunity after the line is unread, though it was first seen days before; answered, it is not', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_old', { score: 80, seen: NOW - 3 * DAY, fit: FIT, why: 'Became an opportunity today' });
  home(raw, 'p_before', { score: 78, seen: NOW - 3 * DAY });
  home(raw, 'p_maybe', { tier: 'maybe', score: 60, seen: NOW - 3 * DAY });
  looked(raw, NOW - 5 * H);
  pushed(raw, 'p_before', NOW - 6 * H);   // told before the line: read
  pushed(raw, 'p_old', NOW - 2 * H);      // told after it: unread
  const page = await html(env, '/');
  const fresh = (p: string) => p.split(/<h2>Unread(?:<span class="cnt">\d+<\/span>)?<\/h2>/)[1]!.split('<div class="sect">')[0]!;
  assert.match(fresh(page), /href="\/\?p=p_old"/, 'under Unread');
  assert.ok(!fresh(page).includes('p=p_before') && !fresh(page).includes('p=p_maybe'), 'one told before the line is read');

  // Answered, before its push or after: the push asks nothing more of him.
  const { env: env2, raw: raw2 } = testDb({ anywhere: true });
  home(raw2, 'p_old', { score: 80, seen: NOW - 3 * DAY });
  home(raw2, 'p_early', { score: 75, seen: NOW - 3 * DAY });
  home(raw2, 'p_other', { score: 70, seen: NOW - 3 * DAY });
  raw2.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES ('p_old', ?, 1), ('p_early', ?, 1)`).run(NOW - H, NOW - 4 * H);
  looked(raw2, NOW - 5 * H);
  pushed(raw2, 'p_old', NOW - 2 * H);
  pushed(raw2, 'p_early', NOW - 2 * H);
  pushed(raw2, 'p_other', NOW - 2 * H);
  const list = await html(env2, '/');
  assert.ok(!fresh(list).includes('p=p_old') && !fresh(list).includes('p=p_early'), 'answered: read');
  assert.match(fresh(list), /href="\/\?p=p_other"/);
});

test('M2: with all read, Unread says when the newest came, a home that became an opportunity among it', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { score: 80, seen: NOW - 6 * DAY });
  pushed(raw, 'p_a', NOW - H);
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, 'p_a', 'page')`).run(NOW - 30 * 60_000);
  const page = await html(env, '/');
  assert.match(page, /<section class="calm"><p>All read\. The newest came (at \d\d:\d\d|yesterday)\.<\/p>/);
});

// ---------------------------------------------------------------- M3: his shortlist first

test('M3: on the home screen his own statuses come first, then the score, so they never fall past the cut', async () => {
  const { env, raw } = testDb({ anywhere: true });
  for (let i = 0; i < 95; i++) home(raw, `p_n${String(i).padStart(2, '0')}`, { score: 80, seen: NOW - DAY });
  home(raw, 'p_mine', { tier: 'maybe', score: 50, seen: NOW - 9 * DAY, mine: 'watching' });
  home(raw, 'p_offer', { score: 76, seen: NOW - 9 * DAY, mine: 'offer' });
  home(raw, 'p_top', { score: 92, seen: NOW - 9 * DAY });
  home(raw, 'p_low', { tier: 'maybe', score: 41, seen: NOW - 9 * DAY });
  const page = await html(env, '/');
  const order = [...page.matchAll(/<li class="row[^"]*"><a href="\/\?p=(p_[a-z0-9]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order.slice(0, 3), ['p_offer', 'p_mine', 'p_top'], 'his two first, by score, then the best scored');
  assert.ok(!order.includes('p_low'), 'the lowest score is past the cut');
  // Among equal scores, the most recently judged first: what became an opportunity today is not cut.
  const more = /<a class="link" href="([^"]+)">\d+ more in All homes/.exec(page);
  assert.ok(more, 'the list says how many more');
  assert.equal((await as(env, more[1]!.replace(/&amp;/g, '&'))).status, 200, 'and that link opens All homes');
});

test('M3: among equal scores the most recently judged home comes first', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_early', { score: 75, seen: NOW - 9 * DAY, judged: NOW - 5 * DAY });
  home(raw, 'p_today', { score: 75, seen: NOW - 9 * DAY, judged: NOW - H, run: 'r_9' });
  const page = await html(env, '/');
  assert.ok(at(page, 'href="/?p=p_today"') < at(page, 'href="/?p=p_early"'));
});

// ---------------------------------------------------------------- S1: the sources in one quiet line

function sources(raw: DatabaseSync) {
  const run = (id: string, started: number, finished: number) =>
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status, summary) VALUES (?, 'normal', ?, ?, 'done', ?)`).run(id, started, finished, `judged 4 (2 opportunity), 30 waiting, 0 failed, 60 not checked`);
  const health = (runId: string, source: string, outcome: string) =>
    raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome, seen, read) VALUES (?, ?, 1153, 1133, 0, 0, ?, 1133, 9)`).run(runId, source, outcome);
  run('r_old', NOW - 5 * DAY, NOW - 5 * DAY + 60_000);
  health('r_old', 'site-a', 'ok'); health('r_old', 'site-b', 'parse_error');
  run('r_read', NOW - 3 * DAY - H, NOW - 3 * DAY);
  health('r_read', 'site-a', 'ok'); health('r_read', 'site-b', 'parse_error');   // twice running
  run('r_judge', NOW - 10 * 60_000, NOW - 5 * 60_000);   // judged only: read no source
}

test('S1: a run that only judged is no check: the sources were checked when a run last read them', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sources(raw);
  const report = await sourceReport(env, NOW);
  assert.equal(report.checked, NOW - 3 * DAY - H, 'the start of the last run that read the sources');
  assert.deepEqual(report.sources.map((s) => [s.source, s.checked]), [['site-a', NOW - 3 * DAY - H], ['site-b', NOW - 3 * DAY - H]]);
});

test('S1: source trouble is one quiet line on the home screen, timed from the last run that read the sources', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sources(raw);
  home(raw, 'p_a', { score: 80 });
  const page = await html(env, '/');
  assert.ok(!page.includes('class="calm bad"'), 'no red headline');
  const line = /<p class="(statusline|quiet)[^"]*">((?:(?!<\/p>)[\s\S])*Site B(?:(?!<\/p>)[\s\S])*)<\/p>/.exec(page);
  assert.ok(line, 'one line names the source');
  assert.match(line![2]!, /Checked 3 days ago/, 'timed from the run that read the sources');
  assert.match(line![2]!, /<a class="hit" href="\/health">Details<\/a>/);
  const top = words(page.slice(at(page, '<section class="list"'), at(page, '<div class="sect"')));
  assert.ok(!/minutes ago/.test(top), 'not from the run that only judged');
  assert.equal((top.match(/Site B/g) ?? []).length, 1, 'said once');
  assert.ok(at(page, '<p class="quiet">') < at(page, '<h2>Unread'), 'under the title, above the day’s sections');
  assert.match(page, /<section class="calm"><p>All read\./, 'the day keeps its own sentence');
});

test('S1: Health starts with a row per source, and says of a run that only judged what it did in plain words', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sources(raw);
  home(raw, 'p_a', { run: 'r_judge' });
  const page = await html(env, '/health');
  const table = /<section class="run src"><h2>Sources<\/h2><div class="tbox"><table>([\s\S]*?)<\/table>/.exec(page);
  assert.ok(table, 'a table of the sources');
  assert.ok(at(page, 'class="run src"') < at(page, /<section class="run"><h2>Scheduled run/), 'before the runs');
  const rows = [...table![1]!.matchAll(/<tr( class="bad")?><td>([^<]+)<\/td>/g)].map((m) => [m[2], Boolean(m[1])]);
  assert.deepEqual(rows, [['Site A', false], ['Site B', true]]);
  assert.match(table![1]!, /Last read 3 days ago/);
  const text = words(page);
  assert.ok(!/not checked/.test(text), 'no word of the run’s own bookkeeping');
  assert.match(text, /Read no source; judged 1 home\./);
});

// ---------------------------------------------------------------- S2: the reasons above the rows

test('S2: the reasons come above the −/+ rows, each kind under a heading', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { fit: FIT, red_flags: ['No lift, fourth floor'], tradeoffs: ['Small terrace'], unknowns: ['Age of the roof?'] });
  const page = await html(env, '/p/p_a');
  const watch = at(page, /<h3[^>]*>Watch out<\/h3>/), give = at(page, /<h3>You give up<\/h3>/), ask = at(page, /<h3>Ask the agent<\/h3>/);
  // A push opens a decision: the red flags sit with the judges' sentence, above his answer,
  // their heading for a screen reader; the other two under the answer, headed on screen.
  assert.ok(watch < at(page, 'No lift, fourth floor') && at(page, 'No lift, fourth floor') < at(page, '<form class="ans"'), 'the red flags above the answer');
  assert.ok(at(page, '<form class="ans"') < give, 'what he gives up under it');
  assert.ok(give < at(page, 'Small terrace') && at(page, 'Small terrace') < ask && ask < at(page, 'Age of the roof?'));
  assert.ok(at(page, 'Age of the roof?') < at(page, '<ul class="mkr">'), 'above the rows he teaches with');
  const { env: env2, raw: raw2 } = testDb({ anywhere: true });
  home(raw2, 'p_b', { fit: FIT, tradeoffs: ['Small terrace'] });
  const one = await html(env2, '/p/p_b');
  assert.ok(!one.includes('Watch out') && !one.includes('Ask the agent'), 'a heading only over reasons there are');
});

// ---------------------------------------------------------------- S3: the station first

test('S3: "Where it is" leads with the nearest major station, as the judge measures it', async () => {
  assert.equal(nearestStation(51.17, 4.4, OWNER_STATIONS)?.name, 'Antwerp-Berchem');
  assert.equal(nearestStation(51.01, 4.473, OWNER_STATIONS)?.name, 'Mechelen station');
  assert.equal(nearestStation(51.24, 4.42, OWNER_STATIONS)?.name, 'Antwerp-Central');
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { postcode: '2610', lat: 51.17, lon: 4.4 });
  const page = await html(env, '/p/p_a');
  assert.match(page, /<p class="l"><span>Where it is<\/span><b><span aria-hidden="true">3,9 km from Antwerp-Berchem<\/span><span class="vh">3\.9 km from Antwerp-Berchem<\/span><\/b><\/p>/);
  assert.ok(!/from the Grote Markt/.test(page));
});

// ---------------------------------------------------------------- S4: targets and faint text

/** WCAG contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

test('S4: faint text reads at 4.5:1 or better on the page and on the panel, light and dark', () => {
  const full = (hex: string) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex);
  const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--(faint|bg|wash):(#[0-9a-f]{6}|#[0-9a-f]{3})\b/g)].map((m) => [m[1], full(m[2]!)]));
  const light = tokens(/:root\{([^}]*)\}/.exec(CSS)![1]!);
  const dark = tokens(/@media \(prefers-color-scheme:dark\)\{:root\{([^}]*)\}/.exec(CSS)![1]!);
  for (const [theme, t] of [['light', light], ['dark', dark]] as const) {
    for (const ground of ['bg', 'wash'] as const) {
      const ratio = contrast(t.faint!, t[ground]!);
      assert.ok(ratio >= 4.5, `${theme}: --faint ${t.faint} on --${ground} ${t[ground]} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('S4: every control he taps is at least 44 by 44', () => {
  const rule = (css: string, sel: string) => {
    const m = new RegExp(`(?:^|[}\\n])${sel.replace(/[.>]/g, (c) => `\\${c}`)}\\{([^}]*)\\}`).exec(css);
    assert.ok(m, `a rule for ${sel}`);
    return m![1]!;
  };
  const px = (decl: string, prop: string) => Number(new RegExp(`(?:^|;)${prop}:(\\d+)px`).exec(decl)?.[1] ?? 0);
  const pm = rule(CSS, '.pm button');
  assert.ok(px(pm, 'width') >= 44 && px(pm, 'height') >= 44, `the − and +: ${pm}`);
  assert.ok(px(rule(PLACE_CSS, '.sw a'), 'min-height') >= 44, 'Aerial, Map and Area');
  assert.ok(px(rule(CSS, '.dd>summary'), 'min-height') >= 44, 'Filters, Sort and the filter pills');
  assert.ok(px(rule(CSS, '.d ul.src a'), 'min-height') >= 44, 'the portal links');
  assert.ok(px(rule(SAME_CSS, '.adsrc a'), 'min-height') >= 44, 'Open ad');
  // And the ones the audit of every page at 393 px found besides: Skip, Not sure, the typed price, Clear all.
  assert.ok(px(rule(CSS, '.calhead .btn'), 'min-height') >= 44, 'Skip');
  assert.ok(px(rule(SAME_CSS, '.askbar .later'), 'min-height') >= 44, 'Not sure, ask me later');
  assert.ok(px(rule(CSS, '.typed summary'), 'min-height') >= 44, 'Type a price or a minimum');
  assert.ok(px(rule(CSS, '.act a'), 'min-height') >= 44, 'Clear all, in the Filters sheet');
  // Links inside a sentence keep their place in it and take their 44 px from a box around them.
  assert.match(CSS, /\.hit::after\{content:"";position:absolute;inset:-1[3-9]px/, 'Details, and any link in a line of text');
  assert.match(SAME_CSS, /\.quiet1 a::after\{content:"";position:absolute;inset:-1[3-9]px/, 'The ads');
});

// ---------------------------------------------------------------- S5: the score in words

test('S5: where the score is drawn, it is said too: higher than so many of his other homes', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { score: 76, fit: FIT });
  for (const [id, score] of [['p_b', 60], ['p_c', 70], ['p_d', 80]] as const) home(raw, id, { score });
  const page = await html(env, '/p/p_a');
  // A push opens a decision: the sentence under his answers, the drawing in The numbers.
  assert.match(page, /<form class="ans"[\s\S]*?<\/form>[\s\S]*?<p class="cap rank">Higher than 2 of your 3 other homes\.<\/p>/);
  assert.match(page, /<span>Score<\/span><b>76 of 100<\/b><\/p><svg class="score[^"]*"[^>]*aria-hidden="true">/);
  assert.ok(!page.includes('your other homes</text>'), 'no key in the drawing that the sentence says better');
});

// ---------------------------------------------------------------- S6: one number style, plain names

test('S6: thousands with a dot and decimals with a comma, in every number the site writes', async () => {
  assert.equal(kmWords(4.62), '4,6 km');
  const { env, raw } = testDb({ anywhere: true });
  raw.exec(`WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 1298)
            INSERT INTO properties (id, postcode, first_seen, last_seen) SELECT 'p_' || x, '2800', 1, 1 FROM c`);
  const all = await html(env, '/all');
  assert.match(all, /1\.298 homes/);
  assert.ok(!all.includes('1,298'));
  assert.match(all, /'Show '\+[a-zA-Z.]+\(j\.n\)\+' homes'/, 'the Filters sheet counts in the same style');

  const { env: env2, raw: raw2 } = testDb({ anywhere: true });
  home(raw2, 'p_a', { price: 285000, score: 80 });   // pushed: at the floor or over (store.ts ALERT_FLOOR)
  raw2.prepare(`UPDATE hunts SET calibrated_at = 1 WHERE id = '${OWNER_HUNT}'`).run();   // his taste taught: the push gate
  await claimOpportunities(env2, NOW, 5);
  const push = raw2.prepare(`SELECT message FROM pushes WHERE key = 'p_a'`).get() as { message: string };
  assert.match(push.message, /^€ 285\.000/, 'the push too');
});

test('S6: one word for a home not judged, one set of names for the sides of a home, no word of the system', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { fit: FIT, seen: NOW - H });
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new, ingested_at) VALUES ('p_a', '', ?, 'new', '400000', ?)`).run(NOW - H, NOW - H);
  looked(raw, NOW - 2 * DAY);
  const all = words(await html(env, '/all'));
  assert.ok(!all.includes('Not reviewed') && all.includes('Not judged'));
  assert.ok(!/\bVerdict\b/.test(all) && !/\bverdict\b/.test(all), 'the Filters sheet says it plainly');
  const card = words(await html(env, '/'));
  const page = words(await html(env, '/p/p_a'));
  for (const side of ['Place', 'Size', 'State']) {
    assert.ok(card.includes(side), `the card says ${side}`);
    assert.ok(page.includes(side), `the page says ${side} too`);
  }
  for (const other of ['Location', 'Space', 'Condition']) assert.ok(!page.includes(other), `and not ${other}`);
  for (const read of [null, { version: 5, at: NOW - DAY }]) {
    const line = readLine(read, 6);
    assert.ok(!/watcher|version/i.test(line), line);
  }
  assert.match(readLine({ version: 6, at: Date.UTC(2026, 10, 17, 20) }, 6), /17 Nov/);
});

// ---------------------------------------------------------------- C1: rows

test('C1: a row on Opportunities says only the exception, names a home by its place, and its marks have a key', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { fit: FIT, score: 80 });
  home(raw, 'p_b', { tier: 'maybe', fit: FIT, score: 60 });
  home(raw, 'p_c', { street: null, postcode: '2801', score: 79 });
  const page = await html(env, '/');
  const rowOf = (id: string) => new RegExp(`<li class="row[^"]*"><a href="/\\?p=${id}"[\\s\\S]*?</li>`).exec(page)![0];
  assert.ok(!/<span class="tw[^"]*">Opportunity/.test(rowOf('p_a')), 'the screen is Opportunities: its rows do not say it again');
  assert.match(rowOf('p_a'), /<span class="vh">Opportunity/, 'still said to a screen reader');
  assert.match(rowOf('p_b'), /<span class="tw maybe">Maybe<\/span>/);
  assert.match(rowOf('p_c'), /<span class="street"><span class="sn">2801 Heffen<\/span><\/span>/, 'its place, as its page says, not "Address unknown"');
  assert.ok(!/<span>2801 Heffen<\/span>/.test(rowOf('p_c')), 'and not twice');
  assert.match(page, /<p class="markkey">Energy use in kWh\/m²; price per m² against the middle of its postcode, the tick\.<\/p>/, 'a key to the marks: no row draws a ride, so not the ride');
  const all = await html(env, '/all');
  assert.match(all, /<span class="tw opportunity">Opportunity<\/span>/, 'All homes mixes every kind: there the word stays');
  assert.match(await html(env, '/p/p_a'), /<span class="sub">2800 Mechelen, apartment, 2 bedrooms, 95 m²<\/span>/, 'the page’s line has the area');
});

// ---------------------------------------------------------------- C2: slips

test('C2: a row the judge has not seen keeps the grid of the others', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { tier: null, epc: 'D' });
  const page = await html(env, '/all');
  const row = /<li class="row[^"]*"><a href="\/all\?p=p_a"[\s\S]*?<\/li>/.exec(page)![0];
  assert.match(row, /<span class="tw none">Not judged<\/span><\/span><span class="vh">\. <\/span><span class="kml">No location known<\/span><span class="vh">\. <\/span><span class="marks"><span class="rmark en" role="img" aria-label="EPC D"><span class="epcchip"[^>]*>D<\/span><\/span>/,
    'the word where every row has it; the label first among the marks, as in every row');
  assert.ok(!row.split('<span class="facts">')[1]!.split('<span class="tw')[0]!.includes('epcchip'), 'the label sits where it sits in every row, not among the facts');
});

test('C2: the back link sits where it sits on every page, "In use" stays on one line, and noise and rain not read yet are not shown', async () => {
  assert.match(CSS, /\(max-width:959px\)\{\.page>\.back\{margin(?:-left)?:[^};]*-16px\}/, 'on a phone the back link of a page sits at the edge, as on a home');
  assert.match(CSS, /\.vers \.now\{[^}]*white-space:nowrap/);
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a', { postcode: '2800', lat: 51.021, lon: 4.47 });
  const page = await html(env, '/p/p_a');
  assert.match(page, /Where it is/);
  assert.ok(!/Road noise/.test(page) && !/Rain: not read yet/.test(page), 'no row that only says it was not read yet');
});

// ---------------------------------------------------------------- C3: compare without a pair

test('C3: /compare without two homes is a page that says how to get there', async () => {
  const { env } = testDb({ anywhere: true });
  for (const path of ['/compare', '/compare?a=p_a', '/compare?a=x&b=x']) {
    const res = await as(env, path);
    assert.match(res.headers.get('content-type') ?? '', /^text\/html/, path);
    const text = words(await res.text());
    assert.match(text, /Side by side/);
    assert.match(text, /Open a home on your shortlist/);
  }
  assert.match(await html(env, '/compare'), /href="\/all\?mine=watching&amp;mine=visiting&amp;mine=offer"/, 'a way to his shortlist');
});

// ---------------------------------------------------------------- C4: edges

test('C4: an answer saved after an Undo says what it did at once: the Undo’s "Saved" does not hide it', async () => {
  const { env, raw } = testDb({ anywhere: true });
  home(raw, 'p_a');
  const page = await html(env, '/p/p_a');
  const js = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(page)![1]!;
  // A tap whose form says itself what it did (data-said) clears the "Saved" of the tap before it.
  assert.match(js, /if\(!it\.said&&!Q\.some\(x=>x\.part===it\.part\)\)\{saved\[it\.part\]=Date\.now\(\);setTimeout\(paint,2100\)\}else if\(it\.said\)delete saved\[it\.part\]/);
});

test('C4: in landscape nothing sits under the notch or the rounded corners', () => {
  assert.match(CSS, /body\.nav \.main\{[^}]*padding-left:env\(safe-area-inset-left\)[^}]*padding-right:env\(safe-area-inset-right\)/);
  assert.match(CSS, /\.tabs\{[^}]*padding:4px calc\(2px \+ env\(safe-area-inset-right\)\) env\(safe-area-inset-bottom\) calc\(2px \+ env\(safe-area-inset-left\)\)/);
});
