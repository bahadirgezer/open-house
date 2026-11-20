// Today: the home screen in three sections. Under the title the one
// quiet line about the sources; then "Unread" (with Mail's dot), with its count
// and Mark all read, each row with its dot, its reason and its line of the judges' sentence; then
// "Your shortlist", with Compare; then the rest of his list. Unread is what he has not read:
// pages/read-marks.test.ts holds what that is.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, setStep, testDb } from '../lib/testdb.ts';

// Today says "yesterday" by the calendar in Brussels, and the Worker reads the clock itself. On
// the real clock a home pushed 26 hours ago was "yesterday" only until midnight, so this file
// failed between 00:00 and 02:00 and stopped `pnpm ship`. The clock is held at noon in Brussels.
const NOW = Date.UTC(2026, 10, 18, 11);
mock.timers.enable({ apis: ['Date'], now: NOW });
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

interface Home { tier?: string | null; score?: number; why?: string; seen?: number; mine?: string | null; judged?: number; run?: string }
function home(raw: DatabaseSync, id: string, o: Home = {}) {
  const seen = o.seen ?? NOW - 10 * DAY;
  const run = o.run ?? 'r_0';
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', 1000, 1000, 'done')`).run(run);
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2800', 'Teststraat', ?, 'apartment', 2, 400000, 95, 'for_sale', ?, ?)`).run(id, id.slice(2), seen, seen);
  if (o.mine) setStep(raw, id, o.mine);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, '{"photos":[]}', 'h', 'r', 400000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, seen, seen);
  if (o.tier === null) return;
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, ?, ?, 'final', ?, ?, ?, ?, 'jv', 't')`)
    .run(`${id}:${run}:final`, id, run, o.judged ?? seen, o.tier ?? 'opportunity', o.score ?? 70, o.why ?? `why ${id}`, INPUT.hash);
}
const looked = (raw: DatabaseSync, when: number) => raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(when));
const pushed = (raw: DatabaseSync, id: string, when: number) => raw.prepare(
  `INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'pushed', ?)`).run(id, when, when, `https://house.test/p/${id}?via=push`);
const listedNew = (raw: DatabaseSync, id: string, when: number) =>
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, new, ingested_at) VALUES (?, '', ?, 'new', '400000', ?)`).run(id, when, when);

/** The list's sections in order: each heading (its words, without its count) and the homes under it. */
function sections(page: string): Array<{ head: string; ids: string[] }> {
  const list = page.split('<section class="list"')[1]!.split('<section class="detail')[0]!;
  return list.split(/<div class="sect"[^>]*>/).slice(1).map((part) => ({
    head: /^<h2>([^<]+)/.exec(part)?.[1] ?? '',
    ids: [...new Set([...part.matchAll(/<li class="row[^"]*"><a href="\/\?p=(p_[a-z0-9_]+)"/g)].map((m) => m[1]!))],
  }));
}

test('Today: the home tab and the screen are called Today, with the one quiet line about the sources under the title', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  const page = await html(env, '/');
  const tabs = page.split('<nav class="tabs"')[1]!.split('</nav>')[0]!;
  assert.match(tabs, /<a href="\/" class="on" aria-current="page" data-tab="home"><svg[^>]*>[\s\S]*?<\/svg><span>Today<\/span><b class="tbadge" id="tab-unread" data-part><\/b><\/a>/,
    'the tab, with room for its count');
  assert.ok(!tabs.includes('Opportunities'));
  assert.match(page, /<title>Today<\/title>/);
  assert.match(page, /<section class="list" aria-label="Today" data-drawn="\d+"><header class="head"><h1>Today<\/h1><\/header><p class="quiet">[^<]*No source has been read yet\.<\/p>/, 'the title, then the quiet line');
  assert.ok(!page.includes('class="statusline"'), 'one line, said once');
});

test('Today: Unread comes first, with its count and Mark all read: a new opportunity, and news on a home he knew, each row with its dot, why, and its line', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_listed', { score: 60, tier: 'maybe', why: 'New on the market this morning', seen: NOW - H });
  home(raw, 'p_told', { score: 82, why: 'Confirmed: lift and garage box, 2.6 km by bike to Mechelen station', seen: NOW - 6 * DAY });
  home(raw, 'p_before', { score: 90, seen: NOW - 6 * DAY });
  home(raw, 'p_known', { score: 75, mine: 'watching' });
  raw.exec(`UPDATE verdicts SET raw = '{"standout":"Lift and garage box"}' WHERE property_id = 'p_told'`);
  looked(raw, NOW - 5 * H);
  raw.prepare(`INSERT INTO actions (at, kind, property_id, data, asked, screen) VALUES (?, 'status', 'p_known', '{"from":null,"to":"watching","cause":"chosen"}', 2, '/')`).run(NOW - 3 * DAY);
  listedNew(raw, 'p_listed', NOW - H);    // a new ad alone: no news
  pushed(raw, 'p_told', NOW - 2 * H);     // told after the line: unread
  pushed(raw, 'p_before', NOW - 6 * H);   // told before the line: read
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES ('p_known', '', ?, 'status', 'for_sale', 'under_option', ?)`).run(NOW - H, NOW - H);
  const page = await html(env, '/');
  const s = sections(page);
  assert.equal(s[0]!.head, 'Unread', 'the first section');
  assert.deepEqual(s[0]!.ids, ['p_known', 'p_told'], 'the newest news first');
  assert.match(page, /<div class="sect" id="unread-head" data-part><h2>Unread<span class="cnt">2<\/span><\/h2><form method="post" action="\/read-all" data-live data-through><input type="hidden" name="through" value="\d+">/,
    'with its count, and Mark all read up to the moment it was drawn');
  assert.match(page, /<section class="list" aria-label="Today" data-drawn="\d+">/);
  const told = /<li class="row[^"]*"><a href="\/\?p=p_told"[\s\S]*?<\/li>/.exec(page)![0];
  assert.match(told, /<span class="facts"><b class="ureason u-opp" id="ur-p_told" data-part data-home="p_told">New opportunity<\/b>/, 'why, first in its facts');
  assert.match(told, /<span class="stand">Lift and garage box<\/span>/, 'the judges’ standout, its line (the sentence is on its page)');
  assert.ok(!told.includes('Confirmed: lift and garage box'), 'not the judges’ sentence');
  assert.match(told, /<\/a><span class="rm" id="rm-p_told" data-part data-home="p_told"><i class="udot" role="img" aria-label="Unread"><\/i><\/span><\/li>$/, 'the dot');
  const known = /<li class="row[^"]*"><a href="\/\?p=p_known"[\s\S]*?<\/li>/.exec(page)![0];
  assert.match(known, /<b class="ureason u-opt" id="ur-p_known" data-part data-home="p_known">Under option<\/b>/);
  assert.ok(!s[0]!.ids.includes('p_before') && !s[0]!.ids.includes('p_listed'));
  assert.ok(s.slice(1).some((x) => x.ids.includes('p_before')), 'one told before the line is in the rest of his list');
  const before = /<li class="row[^"]*"><a href="\/\?p=p_before"[\s\S]*?<\/li>/.exec(page)![0];
  assert.match(before, /<span class="rm" id="rm-p_before" data-part data-home="p_before"><\/span>/, 'read: no dot, its gutter kept');
  assert.match(page, /<b class="tbadge" id="tab-unread" data-part><span class="vh">, <\/span>2<span class="vh"> unread<\/span><\/b>/, 'Today’s tab says how many');
  assert.ok(!page.includes('<section class="find"'), 'no card: news is a row of Unread');
  assert.ok(!page.includes('New since you looked') && !page.includes('newtag'), 'the New of before is gone');
});

test('Today: his shortlist comes second, with Compare for the first two; whatever the judge called a home he said yes to', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_watch', { score: 80, mine: 'watching' });
  home(raw, 'p_visit', { tier: 'maybe', score: 55, mine: 'visiting' });
  home(raw, 'p_no', { tier: 'no', score: 30, mine: 'offer' });
  home(raw, 'p_new', { score: 85, seen: NOW - H });
  home(raw, 'p_rest', { score: 90 });
  looked(raw, NOW - 5 * H);
  pushed(raw, 'p_new', NOW - H);
  const page = await html(env, '/');
  const s = sections(page);
  assert.deepEqual(s.map((x) => x.head), ['Unread', 'Your shortlist', 'Also on your list']);
  assert.deepEqual(s[1]!.ids, ['p_no', 'p_visit', 'p_watch'], 'the furthest along first: an offer, a visit, then the ones he watches');
  assert.match(page, /<div class="sect"><h2>Your shortlist<\/h2><a class="link hit" href="\/compare\?a=p_no&amp;b=p_visit">Compare<\/a><\/div>/);
  assert.deepEqual(s[2]!.ids, ['p_rest']);
  assert.match(page, /<div class="sect"><h2>Also on your list<\/h2><span>1<\/span><\/div>/);
  const row = /<li class="row[^"]*"><a href="\/\?p=p_no"[\s\S]*?<\/li>/.exec(page)![0];
  assert.match(row, /<span class="mine">Offer made<\/span>/);
  assert.match(row, /<span class="tw no">No<\/span>/, 'a word for the judge’s no: the screen is not named for it');
});

test('Today: Compare needs two homes on his shortlist; without any, there is no shortlist section', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_watch', { score: 80, mine: 'watching' });
  home(raw, 'p_rest', { score: 70 });
  let page = await html(env, '/');
  assert.deepEqual(sections(page).map((x) => x.head), ['Unread', 'Your shortlist', 'Also on your list']);
  assert.match(page, /<div class="sect"><h2>Your shortlist<\/h2><\/div>/, 'one home: nothing to set beside it');
  raw.exec(`DELETE FROM steps`);
  page = await html(env, '/');
  assert.deepEqual(sections(page).map((x) => x.head), ['Unread', 'On your list']);
});

test('Today: a home that is unread and on his shortlist is listed once, under Unread', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_both', { score: 80, mine: 'watching', seen: NOW - 6 * DAY });
  home(raw, 'p_mine', { score: 70, mine: 'watching' });
  looked(raw, NOW - 5 * H);
  pushed(raw, 'p_both', NOW - H);
  const s = sections(await html(env, '/'));
  assert.deepEqual(s[0]!.ids, ['p_both']);
  assert.deepEqual(s[1]!.ids, ['p_mine']);
  assert.equal(s.flatMap((x) => x.ids).filter((id) => id === 'p_both').length, 1);
});

test('Today: with nothing unread, Unread says so, and when the newest news came, with the week of runs drawn under it', async () => {
  const { env, raw } = testDb();
  for (const [id, started, status] of [['r_1', NOW - 30 * H, 'done'], ['r_2', NOW - 6 * H, 'failed'], ['r_3', NOW - H, 'done']] as const)
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, ?)`).run(id, started, started + 60_000, status);
  home(raw, 'p_a', { seen: NOW - 3 * DAY });
  home(raw, 'p_b', { seen: NOW - 3 * DAY });
  looked(raw, NOW - 2 * DAY);
  let page = await html(env, '/');
  assert.match(page, /<div class="sect" id="unread-head" data-part><h2>Unread<\/h2><\/div><section class="calm"><p>All read\.<\/p><svg class="week"[^>]*aria-label="3 runs in the last seven days: 2 finished, 1 failed\."/,
    'nothing came: no count, no Mark all read');
  assert.deepEqual(sections(page)[1]!.ids, ['p_a', 'p_b']);
  pushed(raw, 'p_b', NOW - DAY - 2 * H);
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, 'p_b', 'push')`).run(NOW - DAY);
  page = await html(env, '/');
  assert.match(page, /<h2>Unread<\/h2><\/div><section class="calm"><p>All read\. The newest came yesterday\.<\/p>/, 'read: the newest still says when');
});

test('Today: the rest of his list comes last, with the way to All homes; Same home? and his tasks sit before it', async () => {
  const { env, raw } = testDb();
  for (let i = 0; i < 95; i++) home(raw, `p_n${String(i).padStart(2, '0')}`, { score: 60 });
  home(raw, 'p_mine', { score: 50, mine: 'watching' });
  const page = await html(env, '/');
  const s = sections(page);
  assert.equal(s[2]!.head, 'Also on your list');
  assert.match(page, /<a class="link" href="[^"]+">6 more in All homes<\/a>/);
  assert.ok(at(page, '<a class="task" href="/taste">') > at(page, '<h2>Your shortlist</h2>'), 'teaching it his taste: after his shortlist');
  assert.ok(at(page, '<a class="task" href="/taste">') < at(page, '<h2>Also on your list</h2>'), 'and before the rest');
});

test('Today: a home opened from Today goes back to Today; on a desktop the first unread home is the one open beside the list', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_rest', { score: 90 });
  home(raw, 'p_new', { tier: 'maybe', score: 50, seen: NOW - H });
  looked(raw, NOW - 5 * H);
  pushed(raw, 'p_new', NOW - H);
  const page = await html(env, '/');
  assert.match(page, /<section class="detail auto" aria-label="The home">[\s\S]*?data-shows="p_new"/, 'the first unread home, not the best scored');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM opens`).get()!.n, 0, 'shown beside the list without his asking: not an open');
  assert.match(page, /<a class="back" href="\/#r-p_new"><svg[^>]*>[\s\S]*?<\/svg>Today<\/a>/);
  assert.match(await html(env, '/p/p_rest'), /<a class="back" href="\/#r-p_rest"><svg[^>]*>[\s\S]*?<\/svg>Today<\/a>/);
  const opened = await (await as(env, '/?p=p_rest', { headers: { 'x-live': '1' } })).text();
  assert.match(opened, /<section class="detail" data-title="Teststraat rest"/);
});
