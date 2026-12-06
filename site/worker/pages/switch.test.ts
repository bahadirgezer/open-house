// For someone in two house hunts every page says whose homes it shows, and Today, All homes, the Map and
// Settings carry the one switch, with the other hunt's unread. The switch saves the hunt last chosen,
// sets this browser's cookie, and opens the page it came from on that hunt, saying once where it switched.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, seedHunt, session, setStep, T0, type Made } from '../lib/testdb.ts';
import { HOUR, MOM, MOMS, twoHunts } from '../lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { setUserStatus } from '../store.ts';
import { switchBack } from './switch.ts';
import { CSS } from '../lib/style.ts';
import { MAP_CSS } from '../lib/map-style.ts';

type Env = Made['env'];

const page = async (env: Env, person: string, path: string, headers: Record<string, string> = {}): Promise<string> => {
  const res = await browse(env, path, { redirect: 'manual', headers: { cookie: await session(env, person), ...headers } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
};
const mainOf = (html: string) => html.slice(html.indexOf('<main'), html.lastIndexOf('</main>'));
const titleOf = (html: string) => /<title>([^<]*)<\/title>/.exec(html)?.[1];
const scriptOf = (html: string) => /<script nonce="[0-9a-f]+">([\s\S]*?)<\/script>/.exec(html)![1]!;

/** A switch as its form posts it, without script. */
async function switched(env: Env, person: string, fields: Record<string, string>): Promise<Response> {
  return browse(env, '/switch', { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual',
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
}
const lastHunt = (raw: DatabaseSync) => (raw.prepare(`SELECT last_hunt FROM people WHERE id = ?`).get(OWNER) as { last_hunt: string | null }).last_hunt;
const huntCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('__Host-house_hunt='));

/** Mom & Dad's alerts of p_1 and p_3 (twoHunts) sent two hours ago: unread now, for the owner too. */
function recent(raw: DatabaseSync): void {
  raw.prepare(`UPDATE pushes SET at = ? WHERE hunt_id = ?`).run(Date.now() - 2 * HOUR, MOMS);
}

const SWITCH_TO_MOMS = '<form method="post" action="/switch" class="switch" data-said="Switch to Mom &amp; Dad" data-name="Mom &amp; Dad" data-for="Mom &amp; Dad">'
  + '<input type="hidden" name="hunt" value="h_mom0000000"><input type="hidden" name="back" value="/">\n'
  + '<button aria-label="Switch to Mom &amp; Dad’s homes, 2 unread">Switch to Mom &amp; Dad <span class="cnt" aria-hidden="true">2</span></button></form>';

test('Today says whose, with the switch and the other hunt\'s unread', async () => {
  const { env, raw } = await twoHunts();
  recent(raw);
  const today = mainOf(await page(env, OWNER, '/'));
  assert.ok(today.includes(`<header class="head hunted"><h1>Today<span class="vh">,</span> <span class="whose">Your homes</span></h1>${SWITCH_TO_MOMS}</header>`), today.slice(0, 900));
  // Toward the hunt that is theirs: "Switch to yours", named with its words first (WCAG 2.5.3).
  const moms = mainOf(await page(env, OWNER, `/?c=${MOMS}`));
  assert.match(moms, /<h1>Today<span class="vh">,<\/span> <span class="whose">Mom &amp; Dad’s homes<\/span><\/h1>/);
  assert.match(moms, /<button aria-label="Switch to yours, 1 unread">Switch to yours <span class="cnt" aria-hidden="true">1<\/span><\/button>/, 'the owner\'s own p_1, unread');
  // At none, no number and no "unread".
  raw.prepare(`UPDATE pushes SET at = 1 WHERE hunt_id = ?`).run(MOMS);
  assert.match(mainOf(await page(env, OWNER, '/')), /<button aria-label="Switch to Mom &amp; Dad’s homes">Switch to Mom &amp; Dad<\/button>/);
});

test('the switch saves last chosen, sets the cookie, and opens the page it came from on that hunt', async () => {
  const { env, raw } = await twoHunts();
  const res = await switched(env, OWNER, { hunt: MOMS, back: '/all?sort=new', where: 'tab' });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/all?sort=new&c=h_mom0000000&switched=tab');
  assert.equal(huntCookie(res), '__Host-house_hunt=h_mom0000000; Path=/; Max-Age=34560000; SameSite=Lax; Secure');
  assert.equal(lastHunt(raw), MOMS);
  // With no `where` (no script): "browser".
  assert.equal((await switched(env, OWNER, { hunt: MOMS, back: '/settings' })).headers.get('location'), '/settings?c=h_mom0000000&switched=browser');
});

test('the switch refuses a hunt they aren\'t in, the same for one that exists and one that does not, and writes nothing', async () => {
  const { env, raw } = await twoHunts();
  seedHunt(raw, { id: 'h_else000000', name: 'Else', members: [[MOM, true, 40]] });
  const answers = [];
  for (const hunt of ['h_else000000', 'h_none000000']) {
    const res = await switched(env, OWNER, { hunt, back: '/', where: 'tab' });
    answers.push([res.status, await res.text(), huntCookie(res) ?? null]);
  }
  assert.deepEqual(answers, [[403, 'This house hunt isn\'t yours.', null], [403, 'This house hunt isn\'t yours.', null]]);
  assert.equal(lastHunt(raw), null);
});

test('a switch that is no form is refused in words, and writes nothing', async () => {
  const { env, raw } = await twoHunts();
  const res = await browse(env, '/switch', { method: 'POST', body: '{"hunt":"h_mom0000000"}', redirect: 'manual',
    headers: { cookie: await session(env, OWNER), 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } });
  assert.deepEqual([res.status, await res.text(), huntCookie(res) ?? null, lastHunt(raw)], [400, 'not a form', null, null]);
});

test('the switch\'s way back names no hunt and says nothing', async () => {
  // The page's own address, without its hint (switchBack sets it) or the notice's word: a hint naming a
  // hunt that isn't theirs is never drawn back into the page (shown.test.ts).
  const { env } = await twoHunts();
  const backs = (html: string) => [...html.matchAll(/class="switch"[^>]*><input type="hidden" name="hunt" value="[^"]*"><input type="hidden" name="back" value="([^"]*)">/g)].map((m) => m[1]);
  assert.deepEqual(backs(await page(env, OWNER, `/all?sort=price_asc&c=${OWNER_HUNT}&switched=tab`)), ['/all?sort=price_asc', '/all?sort=price_asc'], 'the rail\'s and the list\'s');
  assert.deepEqual(backs(await page(env, OWNER, `/?c=${MOMS}`)), ['/', '/'], 'Today');
});

test('back is a page of theirs, or Today', () => {
  for (const raw of ['https://example.com', '//example.com', '/\\example.com', '/%09/example.com', '/logout', '/hunts', '/p/x/react', '', 'all']) {
    assert.equal(switchBack(raw, MOMS), `/?c=${MOMS}`, raw);
  }
  const twice = switchBack(`/all?c=h_aaaaaaaaaa&sort=new&c=h_bbbbbbbbbb&said=x&want=y&switched=tab`, MOMS);
  const u = new URL(twice, 'https://house.test');
  assert.equal(u.pathname, '/all');
  assert.deepEqual(u.searchParams.getAll('c'), [MOMS], 'one c, the right one');
  assert.deepEqual([...u.searchParams.keys()].sort(), ['c', 'sort'], 'said, want and switched taken out');
  assert.equal(switchBack('/p/p_1', MOMS), `/p/p_1?c=${MOMS}`, 'a home of theirs');
  assert.equal(switchBack('/all/map?zoom=13', MOMS), `/all/map?zoom=13&c=${MOMS}`, 'the Map');
});

test('the notice is said once, in words true for the device', async () => {
  const { env } = await twoHunts();
  const notice = async (where: string) => /<p class="switched">([^<]*)<\/p>/.exec(await page(env, OWNER, `/?switched=${where}`))?.[1];
  assert.equal(await notice('ios'), 'Switched in this app. Safari and your laptop keep their own.');
  assert.equal(await notice('android'), 'Switched on this phone. Your laptop keeps its own.');
  assert.equal(await notice('tab'), 'Switched in this tab. Your other tabs keep theirs.');
  assert.equal(await notice('browser'), 'Switched in this browser.');
  assert.equal(await notice('elsewhere'), 'Switched in this browser.');
  assert.doesNotMatch(await page(env, OWNER, '/'), /class="switched"/, 'the next page says nothing');
});

test('someone in one hunt: no notice, and no switch', async () => {
  const { env } = await twoHunts();
  assert.doesNotMatch(await page(env, MOM, '/?switched=tab'), /class="switched"/);
  assert.equal((await switched(env, MOM, { hunt: MOMS, back: '/', where: 'tab' })).status, 404);
});

test('after a switch the h1 takes focus', async () => {
  const { env } = await twoHunts();
  const html = await page(env, OWNER, '/?switched=tab');
  assert.match(mainOf(html), /<h1 tabindex="-1">Today/);
  assert.match(scriptOf(html), /addEventListener\('load',\(\)=>\{const s=document\.querySelector\('p\.switched'\),h=s&&s\.previousElementSibling;if\(h&&h\.matches\('h1'\)\)h\.focus\(\)\}\)/);
  assert.doesNotMatch(mainOf(await page(env, OWNER, '/')), /<h1 tabindex/);
});

test('the line is read in order', async () => {
  const { env } = await twoHunts();
  for (const path of ['/?switched=tab', '/all?switched=tab', '/settings?switched=tab', '/all/map?switched=tab']) {
    const main = mainOf(await page(env, OWNER, path));
    const [h1, notice, sw] = [main.indexOf('<h1'), main.indexOf('<p class="switched">'), main.indexOf('class="switch"')];
    assert.ok(h1 >= 0 && h1 < notice && notice < sw, `${path}: ${[h1, notice, sw]}`);
  }
});

test('titles end with the short name for two or more', async () => {
  const { env } = await twoHunts();
  const titles = [];
  for (const path of ['/', `/?c=${MOMS}`, '/all', '/all/map', `/settings?c=${MOMS}`, `/guidance?c=${MOMS}`]) titles.push(titleOf(await page(env, OWNER, path)));
  assert.deepEqual(titles, ['Today · Yours', 'Today · Mom &amp; Dad', 'All homes · Yours', 'Map · Yours', 'Settings · Mom &amp; Dad', 'Guidance · Mom &amp; Dad']);
});

test('whose homes, on every page of a hunt', async () => {
  const { env } = await twoHunts();
  const paths = ['/all', '/all/map', '/settings', '/guidance', '/search', '/taste', '/judges', '/compare?a=p_1&b=p_2'];
  for (const path of paths) {
    assert.ok(mainOf(await page(env, OWNER, path)).includes('<span class="vh">,</span> <span class="whose">Your homes</span></h1>'), `${path}, the owner's`);
    const theirs = `${path}${path.includes('?') ? '&' : '?'}c=${MOMS}`;
    assert.ok(mainOf(await page(env, OWNER, theirs)).includes('<span class="vh">,</span> <span class="whose">Mom &amp; Dad’s homes</span></h1>'), theirs);
  }
});

test('Mom & Dad\'s sections and Settings speak for its people', async () => {
  const { env, raw } = await twoHunts();
  const mom = { person: MOM, hunt: MOMS };
  setStep(raw, 'p_3', 'watching', T0, MOMS, MOM);
  const at = Date.now() - HOUR;
  assert.equal(await setUserStatus(env, mom, 'p_2', 'watching', at, 'chosen', '/'), true);
  assert.equal(await setUserStatus(env, mom, 'p_2', null, at + 1, 'chosen', '/'), true);
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale, kind, text, base_version, hunt_id) VALUES ('pr_m', 1000, '+ x', 'A garden.', 'preferences', 'x', 2, ?)`).run(MOMS);
  const whole = await page(env, OWNER, `/?c=${MOMS}`);
  const today = mainOf(whole);
  // Today's tasks, and the rail's link to the taste page, speak for them too.
  assert.match(today, /<b>A suggestion for Mom &amp; Dad’s guidance<\/b>/);
  assert.match(today, /<b>Teach it Mom &amp; Dad’s taste<\/b>/);
  assert.match(whole, /data-tab="taste">Teach it Mom &amp; Dad’s taste/);
  assert.doesNotMatch(whole, /Teach it your taste|A suggestion for your/);
  assert.match(await page(env, OWNER, '/'), /data-tab="taste">Teach it your taste/, 'the owner\'s own hunt: "your"');
  assert.match(today, /<h2>Mom &amp; Dad’s shortlist<\/h2>/);
  assert.match(today, /<h2>Also on Mom &amp; Dad’s list<\/h2>/);
  assert.match(today, /aria-label="Taken off Mom &amp; Dad’s shortlist this week"/);
  const settings = mainOf(await page(env, OWNER, `/settings?c=${MOMS}`));
  assert.match(settings, /<h2>What Mom &amp; Dad want<\/h2>/);
  assert.match(settings, /Teach it Mom &amp; Dad’s taste/);
  // The owner's own, as someone in one hunt reads them.
  const own = mainOf(await page(env, OWNER, '/settings'));
  assert.match(own, /<h2>What you want<\/h2>/);
  assert.match(own, /Teach it your taste/);
});

test('logging out clears the hunt\'s cookie', async () => {
  const { env } = await twoHunts();
  const res = await browse(env, '/logout', { method: 'POST', redirect: 'manual', headers: { cookie: await session(env, OWNER), 'sec-fetch-site': 'same-origin' } });
  assert.equal(huntCookie(res), '__Host-house_hunt=; Path=/; Max-Age=0; SameSite=Lax; Secure');
});

test('someone in one hunt sees no switch and no hunt names', async () => {
  const { env } = await twoHunts();
  const titles = [];
  for (const path of ['/', '/all', '/all/map', '/settings']) {
    const html = await page(env, MOM, path);
    assert.doesNotMatch(html, /class="switch"|class="whose"|class="head hunted"|class="rh"/, path);
    titles.push(titleOf(html));
  }
  assert.deepEqual(titles, ['Today', 'All homes', 'Map', 'Settings']);
});

test('on a computer the rail starts with whose homes and the switch', async () => {
  const { env, raw } = await twoHunts();
  recent(raw);
  const html = await page(env, OWNER, '/all?sort=price_asc');
  const nav = html.slice(html.indexOf('<nav class="tabs"'), html.indexOf('</nav>'));
  assert.ok(nav.includes('<span class="brand">house</span><div class="rh"><p>Your homes</p><form method="post" action="/switch" class="switch"'), nav.slice(0, 400));
  assert.match(nav, /<input type="hidden" name="back" value="\/all\?sort=price_asc">/, 'it opens the page it came from');
  assert.match(nav, /aria-label="Switch to Mom &amp; Dad’s homes, 2 unread"/);
});

/** The declarations of the rule whose selector list holds exactly `selector`, inside the media block that opens with `media`, or outside any when none. */
function rule(selector: string, media: string | null = null, sheet = CSS): string | null {
  const blocks = media === null ? [sheet.replace(/@(?:media|container|supports)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')]
    : [...sheet.matchAll(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)].filter((m) => m[0].startsWith(media)).map((m) => m[1]!);
  for (const css of blocks) {
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (m[1]!.split(',').map((s) => s.trim()).includes(selector)) return m[2]!;
    }
  }
  return null;
}

test('the switch and the line are in rem, wrap, and are never shown twice', () => {
  const sw = rule('.switch button')!;
  assert.match(sw, /flex-wrap:wrap/, 'the button\'s words wrap, never cut');
  assert.match(sw, /min-height:2\.75rem/);
  assert.doesNotMatch(sw, /(?:font-size|padding|min-height|gap|border-radius):[^;]*\dpx/, 'in rem');
  assert.match(rule('.head.hunted')!, /flex-wrap:wrap/, 'the switch goes under the line, whole, when it does not fit beside it');
  const whose = rule('.whose')!;
  assert.match(whose, /display:block/);
  assert.doesNotMatch(whose, /(?:font-size|margin|padding):[^;]*\dpx/, 'in rem');
  assert.match(rule('.tabs .rh')!, /display:none/, 'the rail\'s switch: not on a phone');
  assert.match(rule('.head .switch', '@media (min-width:960px)')!, /display:none/, 'the list\'s own: not on a computer');
  assert.match(rule('.tabs .rh', '@media (min-width:960px)')!, /display:grid/, 'the rail\'s, on a computer');
  assert.match(rule('.tabs .rh .switch button', '@media (min-width:960px)')!, /flex-wrap:nowrap/, 'in the rail the count stays at the end of the line');
});

test('the Map\'s head is a card of its own over the tiles, and smaller than a list\'s', () => {
  // Over the map a bare h1 sits on the tiles, and a list's 1.75rem h1 with its line covers the map at large text.
  const head = rule('.tm-top>.head', null, MAP_CSS)!;
  assert.match(head, /background:var\(--raise\)/);
  assert.match(head, /border-radius:14px/, 'as the filters\' card under it');
  assert.match(rule('.tm-top>.head h1', null, MAP_CSS)!, /font-size:1\.25rem/);
  assert.match(rule('.tm-top>.head', '@media (min-width:960px)', MAP_CSS)!, /border-radius:0/, 'on a computer, a bar like the filters\'');
});
