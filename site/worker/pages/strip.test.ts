// A home's strip: for someone in two or more hunts, a line per hunt, in one order everywhere, after the facts line and before the
// panel. Each line is one sentence: the hunt's short name, its judge's word (or why the home is outside
// its search), its answer, the news this visit read, and toward another hunt, "See this home for …".
//
// twoHunts: the owner in their own hunt and helping in Mom & Dad's. p_1 is the owner's final opportunity
// (90) and Mom & Dad's maybe (50); neither hunt has an answer on it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, DAD, fiveHunts, HOUR, LISA, LISAS, MOM, MOMS, SARAS, threeHunts, TIMS, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, post, session, T0, type Made } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { addReaction, takeBack } from '../store.ts';
import { STRIP } from '../lib/html.ts';
import { CSS } from '../lib/style.ts';

type Env = Made['env'];
const SEARCH = { types: ['house', 'apartment'], postcodes: ['2800'], price_min: null, price_max: 300_000, bedrooms_min: null };
/** Mom & Dad's search, which has p_1 (2800, € 400.000). */
const THEIRS = { ...SEARCH, postcodes: ['2800', '2811'], price_max: 450_000 };

async function html(env: Env, person: string, path: string): Promise<string> {
  const res = await browse(env, path, { headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}

const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** The strip of a page: its nav, whole. */
const stripOf = (page: string) => /<nav class="hstrip" aria-label="This home in your house hunts"><ul role="list">[\s\S]*?<\/ul><\/nav>/.exec(page)?.[0] ?? '';
/** The textContent of each line (each span role="text"), in the order drawn, its hidden commas included. */
function lines(strip: string): string[] {
  const out: string[] = [];
  for (let i = strip.indexOf('<span role="text">'); i >= 0; i = strip.indexOf('<span role="text">', i + 1)) {
    const tags = /<\/?span\b[^>]*>/g;
    tags.lastIndex = i;
    let depth = 0, end = strip.length, m: RegExpExecArray | null;
    while ((m = tags.exec(strip))) {
      depth += m[0][1] === '/' ? -1 : 1;
      if (depth === 0) { end = tags.lastIndex; break; }
    }
    out.push(unesc(strip.slice(i, end).replace(/<[^>]+>/g, '')));
  }
  return out;
}
/** Whether the home is unread in the list a page shows: its row's dot. */
const unreadIn = (page: string, id = 'p_1') => new RegExp(`id="rm-${id}"[^>]*><i class="udot"`).test(page);
/** The switch's number toward the other hunt, on a page for someone in two hunts: 0 when it shows none. */
const switchCount = (page: string) => Number(/<form method="post" action="\/switch" class="switch"[\s\S]*?<button aria-label="[^"]*?(?:, (\d+) unread)?">/.exec(page)?.[1] ?? 0);

test('a line per hunt, each one sentence', async () => {
  const { env } = await twoHunts();
  // The owner's own panel.
  const page = await html(env, OWNER, '/p/p_1');
  const own = stripOf(page);
  assert.deepEqual(lines(own), ['Yours shown below, Opportunity 90, No answer yet', 'Mom & Dad, Maybe 50, No answer yet, See this home for Mom & Dad ›']);
  assert.match(own, new RegExp(String.raw`^<nav class="hstrip" aria-label="This home in your house hunts"><ul role="list"><li id="strip-p_1" data-part data-home="p_1" data-hunt="${OWNER_HUNT}" class="on" aria-current="true"><span role="text">`),
    'the panel\'s line, the one part, no link');
  assert.match(own, /<li><a href="\/p\/p_1\?c=h_mom0000000" data-strip><span role="text">/, 'another hunt\'s line, whole inside its link');
  assert.equal(own.match(/<a /g)?.length, 1);
  assert.equal(own.match(/<span class="vh">,<\/span> /g)?.length, 5, 'its parts joined by hidden commas');
  assert.ok(page.indexOf('class="sub1"') < page.indexOf('<nav class="hstrip"') && page.indexOf('<nav class="hstrip"') < page.indexOf('<section class="v"'),
    'after the facts line, before the panel');
  // Mom & Dad's panel. The lines keep their order; "shown below" moves.
  assert.deepEqual(lines(stripOf(await html(env, OWNER, '/p/p_1?c=h_mom0000000'))),
    ['Yours, Opportunity 90, No answer yet, See this home for you ›', 'Mom & Dad shown below, Maybe 50, No answer yet']);
  // A home opened over Today, or over All homes, has it too: that open reads it in every hunt.
  for (const path of ['/?p=p_1', '/all?p=p_1']) assert.equal(lines(stripOf(await html(env, OWNER, path))).length, 2, path);
});

test('an answer says who gave it, by that hunt\'s crew', async () => {
  const { env } = await twoHunts();
  await addReaction(env, { person: MOM, hunt: MOMS }, 'p_1', 1, null, null, Date.UTC(2026, 10, 30, 12), null, '/p/p_1', { shortlist: true });
  await addReaction(env, { person: OWNER, hunt: OWNER_HUNT }, 'p_1', -1, null, null, Date.now() - HOUR, null, '/p/p_1');
  assert.deepEqual(lines(stripOf(await html(env, OWNER, '/p/p_1'))),
    ['Yours shown below, Opportunity 90, You said “Not for me”', 'Mom & Dad, Maybe 50, Mom said “Worth a visit”, 30 Nov, See this home for Mom & Dad ›']);
});

test('another hunt\'s news is said once, and read', async () => {
  // Dad took back the owner's "Worth a visit" in Mom & Dad's. The owner opens the home on their own panel.
  const { env } = await twoHunts();
  await addReaction(env, { person: OWNER, hunt: MOMS }, 'p_1', 1, null, null, Date.now() - 2 * HOUR, null, '/p/p_1', { shortlist: true });
  assert.equal(await takeBack(env, { person: DAD, hunt: MOMS }, 'p_1', Date.now() - HOUR, '/p/p_1', { over: OWNER }), true);
  assert.ok(unreadIn(await html(env, OWNER, '/?c=h_mom0000000')), 'unread in Mom & Dad\'s Today');
  const before = switchCount(await html(env, OWNER, `/?c=${OWNER_HUNT}`));
  assert.ok(before >= 1, `the switch counts it: ${before}`);
  const line = lines(stripOf(await html(env, OWNER, '/p/p_1')))[1]!;
  assert.equal(line, 'Mom & Dad, Maybe 50, No answer yet, New: Dad took back your “Worth a visit”, See this home for Mom & Dad ›');
  assert.ok(!unreadIn(await html(env, OWNER, '/?c=h_mom0000000')), 'Mom & Dad\'s Today no longer has it');
  assert.equal(switchCount(await html(env, OWNER, `/?c=${OWNER_HUNT}`)), before - 1, 'the switch\'s number, one less');
  assert.ok(!stripOf(await html(env, OWNER, '/p/p_1')).includes('New:'), 'the next visit says no "New:"');
});

test('news a run made stale is still said', async () => {
  // The news is read before the visit (Mom & Dad's marks kept), then a run's batch moves `data` and `news`: the
  // marks are worked out again on the page that opens the home, and its strip still says the news.
  const { env } = await twoHunts();
  await addReaction(env, { person: OWNER, hunt: MOMS }, 'p_1', 1, null, null, Date.now() - 2 * HOUR, null, '/p/p_1', { shortlist: true });
  assert.equal(await takeBack(env, { person: DAD, hunt: MOMS }, 'p_1', Date.now() - HOUR, '/p/p_1', { over: OWNER }), true);
  await html(env, OWNER, '/?c=h_mom0000000');   // Mom & Dad's marks, worked out and kept
  const res = await post(env, '/api/ingest', { run: { id: 'r_2', kind: 'normal', started: T0 + HOUR, finished: T0 + HOUR + 60_000 },
    properties: [{ id: 'p_3', postcode: '2800', price: 390000, bedrooms: 2, living_m2: 90, status: 'for_sale' }] });
  assert.equal(res.status, 200, await res.clone().text());
  assert.ok(lines(stripOf(await html(env, OWNER, '/p/p_1')))[1]!.includes('New: Dad took back your “Worth a visit”'));
});

test('three lines in one order', async () => {
  // The owner's, Mom & Dad's, then Lisa's, whichever panel.
  const { env } = await threeHunts();
  for (const path of ['/p/p_1', '/p/p_1?c=h_mom0000000', '/p/p_1?c=h_lisa000000']) {
    const names = lines(stripOf(await html(env, OWNER, path))).map((l) => l.split(',')[0]!.replace(' shown below', ''));
    assert.deepEqual(names, ['Yours', 'Mom & Dad', 'Lisa'], path);
  }
});

test('two hunts that don\'t have the home fold into one last line, one alone does not, and the panel\'s never', async () => {
  // Sara's and Tim & Eva's have searches p_1 is outside of, and nothing of it. Mom & Dad's search has it;
  // Lisa's has no search, and Lisa's answer.
  const made = await fiveHunts();
  const { env, raw } = made;
  for (const hunt of [SARAS, TIMS]) add(raw, 'scopes', { at: T0, author: 'him', json: JSON.stringify(SEARCH), hunt_id: hunt, person_id: OWNER });
  add(raw, 'scopes', { at: T0, author: 'him', json: JSON.stringify(THEIRS), hunt_id: MOMS, person_id: MOM });
  add(raw, 'reactions', { property_id: 'p_1', at: T0, thumb: 1, hunt_id: LISAS, person_id: LISA });
  const strip = stripOf(await html(env, OWNER, '/p/p_1'));
  assert.match(strip, /<li class="fold"><details><summary>Not in Sara’s or Tim &amp; Eva’s search<\/summary><ul role="list">[\s\S]*<\/ul><\/details><\/li><\/ul><\/nav>$/, 'the last line');
  assert.deepEqual(lines(strip).map((l) => l.split(',')[0]), ['Yours shown below', 'Mom & Dad', 'Lisa', 'Sara', 'Tim & Eva']);
  assert.equal(lines(strip)[3], 'Sara, Not in their search, above their price, up to € 300.000, No answer yet, See this home for Sara ›', 'its usual line, in the fold');
  // One alone keeps its line: Tim & Eva's with an answer has the home.
  add(raw, 'reactions', { property_id: 'p_1', at: T0, thumb: -1, hunt_id: TIMS, person_id: OWNER });
  const one = stripOf(await html(env, OWNER, '/p/p_1'));
  assert.doesNotMatch(one, /class="fold"/);
  assert.equal(lines(one).length, 5);
  // The panel's own hunt never folds: Sara's panel, with Tim & Eva's answer taken out again.
  raw.prepare(`UPDATE reactions SET undone_at = ? WHERE hunt_id = ?`).run(T0 + 1, TIMS);
  const sara = stripOf(await html(env, OWNER, '/p/p_1?c=h_sara000000'));
  assert.doesNotMatch(sara, /class="fold"/, 'Sara\'s is the panel\'s, so Tim & Eva\'s is alone');
  assert.ok(lines(sara).includes('Sara shown below, Not in their search, above their price, up to € 300.000, No answer yet'), lines(sara).join(' | '));
});

test('outside a hunt\'s search, its line says why', async () => {
  const { env, raw } = await twoHunts();
  add(raw, 'scopes', { at: T0, author: 'him', json: JSON.stringify(SEARCH), hunt_id: MOMS, person_id: MOM });
  assert.equal(lines(stripOf(await html(env, OWNER, '/p/p_1')))[1], 'Mom & Dad, Not in their search, above their price, up to € 300.000, No answer yet, See this home for Mom & Dad ›');
});

test('nothing of a hunt they aren\'t in', async () => {
  const { env } = await threeHunts();
  const strip = stripOf(await html(env, LISA, '/p/p_1'));
  assert.deepEqual(lines(strip).map((l) => l.split(',')[0]!.replace(' shown below', '')), ['Yours', 'Mom & Dad'], 'Lisa\'s two hunts, their own first');
  assert.ok(!strip.includes(OWNER_HUNT));
});

test('a tap redraws the panel\'s line alone', async () => {
  const { env } = await twoHunts();
  await addReaction(env, { person: OWNER, hunt: MOMS }, 'p_1', 1, null, null, Date.now() - 2 * HOUR, null, '/p/p_1', { shortlist: true });
  assert.equal(await takeBack(env, { person: DAD, hunt: MOMS }, 'p_1', Date.now() - HOUR, '/p/p_1', { over: OWNER }), true);
  const res = await browse(env, '/p/p_1/react', { method: 'POST', body: new URLSearchParams({ thumb: '1', home: 'p_1', hunt: OWNER_HUNT, was: '' }),
    headers: { cookie: await session(env, OWNER), 'sec-fetch-site': 'same-origin', 'x-live': '1' } });
  assert.equal(res.status, 200);
  const reply = await res.text();
  const line = /<li id="strip-p_1" data-part[^>]*>[\s\S]*?<\/li>/.exec(reply)?.[0] ?? '';
  assert.deepEqual(lines(line), ['Yours shown below, Opportunity 90, You said “Worth a visit”']);
  assert.doesNotMatch(reply, /<nav class="hstrip"|data-strip|Mom &amp; Dad, /, 'no other line: Mom & Dad\'s keeps its "New: …"');
});

test('the strip\'s link replaces the page and moves focus', () => {
  assert.match(STRIP, /closest\('a\[data-strip\]'\)/, 'a click on a strip line');
  assert.match(STRIP, /sessionStorage/);
  assert.match(STRIP, /'strip:focus'/);
  assert.match(STRIP, /JSON\.stringify\(\{href,at:Date\.now\(\)\}\)/, 'kept as {href, at}');
  assert.match(STRIP, /location\.replace\(href\)/, 'this page only, its history step replaced');
  assert.match(STRIP, /Date\.now\(\)-s\.at<10000/, 'honoured within 10 seconds');
  assert.match(STRIP, /location\.pathname\+location\.search===s\.href/, 'at that address alone');
  assert.match(STRIP, /addEventListener\('load',/, 'after load');
  assert.match(STRIP, /querySelector\('section\.v>h2\.for'\)/, 'the panel\'s h2');
  assert.match(STRIP, /removeItem\(K\)/, 'any page drops the flag');
});

test('someone in one hunt has no strip', async () => {
  const { env } = await twoHunts();
  const page = await html(env, MOM, '/p/p_1');
  assert.doesNotMatch(page, /<nav class="hstrip"| data-strip>|<li id="strip-/);
});

test('the strip wraps, in rem, in one column, and its lines are big enough to tap', () => {
  const rules = [...CSS.matchAll(/([^{}]*\.hstrip[^{}]*)\{([^}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
  assert.ok(rules.length >= 3, rules.map((r) => r.sel).join(' | '));
  const all = rules.map((r) => r.body).join(';');
  assert.doesNotMatch(all, /font-size:\s*[\d.]+px/, 'type in rem');
  assert.doesNotMatch(all, /grid-template-columns/, 'one column at every size');
  assert.doesNotMatch(all, /white-space:\s*nowrap|text-overflow:\s*ellipsis/, 'it wraps');
  assert.ok(rules.some((r) => /\ba\b|summary|li/.test(r.sel) && /min-height:\s*2\.75rem/.test(r.body)), 'lines of at least 2.75rem');
  assert.ok(rules.some((r) => /overflow-wrap:\s*anywhere/.test(r.body)), 'long names wrap');
});

test('the way to another hunt\'s page hides its chevron from VoiceOver', async () => {
  // "›" may be read out, by the punctuation setting.
  const { env } = await twoHunts();
  assert.match(stripOf(await html(env, OWNER, '/p/p_1')), /<span class="see">See this home for Mom &amp; Dad <span aria-hidden="true">›<\/span><\/span>/);
});
