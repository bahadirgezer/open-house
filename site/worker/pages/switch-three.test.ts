// With three hunts or more the switch is a link to the switch page, with the other hunts' unread added up. The page lists
// every hunt in one order, the one shown as text and each other a row that switches and opens the page
// it came from; on a computer the rail lists the same rows, on every page.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, session, type Made } from '../lib/testdb.ts';
import { add, fiveHunts, HOUR, LISA, LISAS, MOM, MOMS, threeHunts } from '../lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { CSS } from '../lib/style.ts';

type Env = Made['env'];

const get = async (env: Env, person: string, path: string): Promise<Response> =>
  browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person) } });
const page = async (env: Env, person: string, path: string): Promise<string> => {
  const res = await get(env, person, path);
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
};
const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.lastIndexOf('</main>'));
const railOf = (html: string) => { const at = html.indexOf('<div class="rh">'); return at < 0 ? '' : html.slice(at, html.indexOf('</ul></div>', at) + 11); };
const titleOf = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
/** The rows' names, in order: the one shown, then each other's button. */
const rowNames = (html: string) => [...html.matchAll(/<li(?: class="on")?>(?:<div class="item static"><span class="txt"><b>([^<]*)<\/b>|<form[^>]*>(?:<input[^>]*>)*<button class="item"[^>]*><span class="txt">([^<]*)<small>)/g)].map((m) => m[1] ?? m[2]);

/** Unread for the owner beside their own hunt's one: Mom & Dad's two alerts (p_1, p_3), two hours old, and one of Lisa's (p_2). */
function unread(raw: DatabaseSync): void {
  raw.prepare(`UPDATE pushes SET at = ? WHERE hunt_id = ?`).run(Date.now() - 2 * HOUR, MOMS);
  add(raw, 'pushes', { hunt_id: LISAS, kind: 'opportunity', key: 'p_2', at: Date.now() - HOUR, title: 'Opportunity', message: 'Lisa\'s', click: '/p/p_2' });
}

test('the button opens the switch page with every other hunt\'s unread added up', async () => {
  const { env, raw } = await threeHunts();
  unread(raw);
  const today = mainOf(await page(env, OWNER, '/'));
  const button = '<p class="switch"><a href="/switch?back=%2F" aria-label="Switch house hunt, 3 unread in your other house hunts">Switch house hunt <span class="cnt" aria-hidden="true">3</span></a></p>';
  assert.ok(today.includes(`<span class="whose">Your homes</span></h1>${button}</header>`), today.slice(0, 900));
  // From All homes, it opens the switch page with the page it came from, its filters kept.
  assert.match(mainOf(await page(env, OWNER, '/all?sort=price_asc')), /<p class="switch"><a href="\/switch\?back=%2Fall%3Fsort%3Dprice_asc" aria-label="Switch house hunt, 3 unread in your other house hunts">/);
  // None unread in the others: no number, and no "unread".
  raw.prepare(`UPDATE pushes SET at = 1 WHERE hunt_id <> ?`).run(OWNER_HUNT);
  assert.match(mainOf(await page(env, OWNER, '/')), /<p class="switch"><a href="\/switch\?back=%2F" aria-label="Switch house hunt">Switch house hunt<\/a><\/p>/);
});

test('the switch page lists every hunt in one order, the shown one as text', async () => {
  const { env, raw } = await fiveHunts();
  unread(raw);
  const html = await page(env, OWNER, `/switch?back=${encodeURIComponent('/all?sort=price_asc')}`);
  assert.equal(titleOf(html), 'Switch house hunt');
  const main = mainOf(html);
  assert.match(main, /<h1 class="title">Switch house hunt<\/h1>/);
  const list = main.slice(main.indexOf('<ul class="group hunts" role="list">'));
  // The one shown: text, not a button, read "Yours, Showing now. For you. Just you."
  assert.ok(list.startsWith('<ul class="group hunts" role="list"><li class="on"><div class="item static"><span class="txt"><b>Yours</b><span class="vh">, Showing now.</span>'
    + '<small>For you. Just you.</small></span><span class="now" aria-hidden="true">Showing now</span></div></li>'), list.slice(0, 400));
  // Each other: a row that is one button, named as the switch is, with whose after.
  assert.deepEqual([...list.matchAll(/<button class="item" aria-label="([^"]*)">/g)].map((m) => m[1]), [
    'Switch to Mom &amp; Dad’s homes, 2 unread. You help. Mom, Dad, Lisa and you.',
    'Switch to Lisa’s homes, 1 unread. You help. Lisa and you.',
    'Switch to Sara’s homes. You help. Sara and you.',
    'Switch to Tim &amp; Eva’s homes. You help. Tim, Eva and you.',
  ]);
  assert.deepEqual(rowNames(list), ['Yours', 'Mom &amp; Dad', 'Lisa', 'Sara', 'Tim &amp; Eva']);
  // The count before the chevron, none at 0.
  assert.match(list, /<span class="txt">Lisa<small>You help\. Lisa and you\.<\/small><\/span><span class="cnt" aria-hidden="true">1<\/span><svg/);
  assert.match(list, /<span class="txt">Sara<small>You help\. Sara and you\.<\/small><\/span><svg/);
  assert.equal((list.slice(0, list.indexOf('</ul>')).match(/<button/g) ?? []).length, 4, 'the one shown has no button');
});

test('each row switches and opens the page it came from', async () => {
  const { env } = await threeHunts();
  const main = mainOf(await page(env, OWNER, `/switch?back=${encodeURIComponent('/all?sort=price_asc')}`));
  const form = /<form method="post" action="\/switch" data-said="Switch to Lisa" data-name="Lisa" data-for="Lisa"><input type="hidden" name="hunt" value="(h_lisa000000)"><input type="hidden" name="back" value="([^"]*)">/.exec(main);
  assert.ok(form, main.slice(main.indexOf('<ul'), main.indexOf('<ul') + 900));
  assert.equal(form[2], '/all?sort=price_asc');
  const res = await browse(env, '/switch', { method: 'POST', body: new URLSearchParams({ hunt: form[1]!, back: form[2]! }), redirect: 'manual',
    headers: { cookie: await session(env, OWNER), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/all?sort=price_asc&c=h_lisa000000&switched=browser');
  assert.ok(res.headers.getSetCookie().includes('__Host-house_hunt=h_lisa000000; Path=/; Max-Age=34560000; SameSite=Lax; Secure'));
  // Toward the hunt that is theirs: "Switch to yours".
  const theirs = mainOf(await page(env, OWNER, `/switch?c=${LISAS}`));
  assert.match(theirs, new RegExp(String.raw`<form method="post" action="/switch" data-said="Switch to yours" data-name="Yours" data-for="you"><input type="hidden" name="hunt" value="${OWNER_HUNT}"><input type="hidden" name="back" value="/"><button class="item" aria-label="Switch to yours, 1 unread\. For you\. Just you\.">`));
});

test('the order never moves', async () => {
  const { env, raw } = await fiveHunts();
  const order = ['Yours', 'Mom &amp; Dad', 'Lisa', 'Sara', 'Tim &amp; Eva'];
  assert.deepEqual(rowNames(mainOf(await page(env, OWNER, '/switch'))), order, 'Lisa\'s unread at 0');
  for (let i = 1; i <= 9; i++) {
    add(raw, 'properties', { id: `p_l${i}`, postcode: '2800', price: 400000, status: 'for_sale', first_seen: Date.now() - HOUR, last_seen: Date.now() - HOUR });
    add(raw, 'pushes', { hunt_id: LISAS, kind: 'opportunity', key: `p_l${i}`, at: Date.now() - HOUR, title: 'Opportunity', message: 'Lisa\'s', click: `/p/p_l${i}` });
  }
  const nine = mainOf(await page(env, OWNER, '/switch'));
  assert.match(nine, /aria-label="Switch to Lisa’s homes, 9 unread\./);
  assert.deepEqual(rowNames(nine), order, 'at 9');
  const lisas = mainOf(await page(env, OWNER, `/switch?c=${LISAS}`));
  assert.match(lisas, /<li class="on"><div class="item static"><span class="txt"><b>Lisa<\/b>/);
  assert.deepEqual(rowNames(lisas), order, 'with Lisa\'s shown');
});

test('the rail lists them on every page', async () => {
  const { env } = await threeHunts();
  for (const path of ['/', '/p/p_1', '/settings']) {
    const html = await page(env, OWNER, path);
    const rail = railOf(html);
    assert.ok(rail.startsWith('<div class="rh"><p>Your house hunts</p><ul class="group hunts" role="list"><li class="on"><div class="item static"><span class="txt"><b>Yours</b>'), `${path}: ${rail.slice(0, 300)}`);
    assert.deepEqual(rowNames(rail), ['Yours', 'Mom &amp; Dad', 'Lisa'], path);
    assert.deepEqual([...rail.matchAll(/name="back" value="([^"]*)"/g)].map((m) => m[1]), [path, path], `${path}: each row opens this page on its hunt`);
    assert.doesNotMatch(rail, /<svg/, `${path}: no chevrons in the rail`);
    assert.doesNotMatch(rail, /class="switch"/, `${path}: the rows take the button's place`);
  }
});

test('one hunt has no switch page', async () => {
  const { env } = await threeHunts();
  assert.equal((await get(env, LISA, '/switch')).status, 200, 'two hunts: the same page, reached by its address');
  assert.equal((await get(env, MOM, '/switch')).status, 404);
});

test('nothing of a hunt they aren\'t in', async () => {
  // Lisa is in two hunts, their own and Mom & Dad's: the page draws the same, reachable by its address.
  // The owner helps in both, so their name stands in each whose line; the owner's own hunt never does.
  const { env, raw } = await threeHunts();
  raw.prepare(`UPDATE people SET welcomed_at = 1 WHERE id = ?`).run(LISA);
  const main = mainOf(await page(env, LISA, '/switch'));
  assert.deepEqual(rowNames(main), ['Yours', 'Mom &amp; Dad']);
  assert.match(main, /<small>For you\. Lena and you\.<\/small>/);
  assert.match(main, /aria-label="Switch to Mom &amp; Dad’s homes\. You help\. Mom, Dad, Lena and you\."/);
  const rest = main.replaceAll('For you. Lena and you.', '').replaceAll('You help. Mom, Dad, Lena and you.', '');
  assert.doesNotMatch(rest, new RegExp(String.raw`${OWNER_HUNT}|Lena`));
});

test('the back link goes where the switch would', async () => {
  const { env } = await threeHunts();
  for (const [back, to, words] of [
    ['https://example.com', `/?c=${OWNER_HUNT}`, 'Today'],
    ['/logout', `/?c=${OWNER_HUNT}`, 'Today'],
    ['/all?sort=price_asc', `/all?sort=price_asc&amp;c=${OWNER_HUNT}`, 'All homes'],
    ['/all/map', `/all/map?c=${OWNER_HUNT}`, 'Map'],
    ['/settings', `/settings?c=${OWNER_HUNT}`, 'Settings'],
  ]) {
    const main = mainOf(await page(env, OWNER, `/switch?back=${encodeURIComponent(back!)}`));
    const link = /<a class="back" href="([^"]*)"><svg[\s\S]*?<\/svg>([^<]*)<\/a>/.exec(main);
    assert.deepEqual([link?.[1], link?.[2]], [to, words], back);
  }
});

test('Back to the switch page after a switch draws it again for the tab\'s hunt', async () => {
  // The switch page follows the tab's hunt as a list does (main[data-list]:
  // TABS's follow, as it loads and as it comes back from the cache), so the page Back finds, drawn for the hunt the
  // switch left, is drawn again for the tab's and never says "Showing now" of the hunt it left.
  const { env } = await threeHunts();
  const left = await page(env, OWNER, `/switch?back=%2F&c=${OWNER_HUNT}`);
  assert.match(left, new RegExp(`<main class="main" data-hunt="${OWNER_HUNT}" data-list data-several data-person=`), 'a list: drawn again for the tab\'s hunt');
  // Drawn again, its address naming the tab's hunt: Mom & Dad's shown, a row back to the owner's own, and the back link on Mom & Dad's.
  const again = mainOf(await page(env, OWNER, `/switch?back=%2F&c=${MOMS}`));
  assert.match(again, /<li class="on"><div class="item static"><span class="txt"><b>Mom &amp; Dad<\/b>/);
  assert.match(again, /<button class="item" aria-label="Switch to yours, 1 unread\. For you\. Just you\.">/);
  assert.match(again, /<a class="back" href="\/\?c=h_mom0000000">/);
});

test('the rows are a list to a screen reader', async () => {
  // Safari drops a list's role under list-style: none, so it is said.
  const { env } = await threeHunts();
  const html = await page(env, OWNER, '/switch');
  assert.equal((html.match(/<ul class="group hunts" role="list">/g) ?? []).length, 2, 'the page\'s and the rail\'s');
});

/** The declarations of the rule whose selector list holds exactly `selector`, inside the media block that opens with `media`, or outside any when none. */
function rule(selector: string, media: string | null = null): string | null {
  const blocks = media === null ? [CSS.replace(/@(?:media|container|supports)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')]
    : [...CSS.matchAll(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].filter((m) => m[0].startsWith(media)).map((m) => m[1]!);
  for (const css of blocks) {
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (m[1]!.split(',').map((s) => s.trim()).includes(selector)) return m[2]!;
    }
  }
  return null;
}

test('the rows are at least 3.5rem, grow as their words wrap, and keep no fixed height', () => {
  const row = rule('.group.hunts .item')!;
  assert.match(row, /min-height:3\.5rem/, 'over .group .item\'s 56px');
  assert.doesNotMatch(row, /(?:^|;)height:/);
  assert.doesNotMatch(row, /(?:min-height|padding|font-size|gap):[^;]*\dpx/, 'in rem');
  // At AX5 on a 320px phone the words took one letter a line beside "Showing now", which could not
  // shrink, and the row ran past the screen: the row wraps, its words a whole line, the rest under them.
  assert.match(row, /flex-wrap:wrap/);
  assert.match(rule('.group.hunts .item .txt')!, /flex:1 1 9em/, 'the words keep 9em before the count goes under them');
  assert.match(rule('.group.hunts .item .txt+*')!, /margin-left:auto/, 'what goes under them keeps to the right');
  assert.match(rule('.group.hunts .item .txt')!, /min-width:0/);
  assert.match(rule('.group.hunts .item .txt')!, /overflow-wrap:anywhere/, 'a long name wraps inside the row');
  assert.match(rule('.group.hunts .on .item')!, /background:var\(--sel\)/, 'the one shown, highlighted as on the rail');
  assert.match(rule('.group.hunts .now')!, /color:var\(--ink\)/, '"Showing now" in ink');
  assert.doesNotMatch(rule('.group.hunts .now')!, /flex:none/, '"Showing now" wraps rather than running past the row at AX5');
  assert.match(row, /padding:\.5rem min\(\.75rem,3vw\)/, 'its sides shrink with the screen, not grow with the text');
  // Five hunts' rows on a laptop 700px tall pushed Health and Log out below the screen, out of reach.
  assert.match(rule('.tabs', '@media (min-width:960px)')!, /overflow-y:auto/, 'the rail scrolls to its foot');
  assert.match(rule('.tabs .rh .group.hunts .item .txt', '@media (min-width:960px)')!, /flex-basis:6em/, 'in the rail a count stays beside its words');
  assert.match(rule('.switch>a')!, /min-height:2\.75rem/, 'the link looks as the two hunts\' button');
  assert.match(rule('.tabs .rh .group', '@media (min-width:960px)')!, /margin:0/, 'in the rail, no group\'s margins');
});
