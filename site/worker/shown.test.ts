// For someone in two or more hunts a list shows, in this order, its address's hint when it
// comes from this site, the device's cookie, the server's last chosen, then the hunt that is for them;
// a hunt's own page shows its hint, and moves nothing; nothing of a hunt they aren't in is drawn. And
// the reader's words for a hunt (crew.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, session, type Made } from './lib/testdb.ts';
import { add, DAD, LISA, LISAS, MOM, MOMS, threeHunts, twoHunts } from './lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT, whoIs, type Who } from './people.ts';
import { crewOf, forName, homesOf, isYours, shortName, whoseLine, withWhom } from './crew.ts';
import { HUNT_COOKIE } from './shown.ts';
import { savePreferences } from './store.ts';

type Env = Made['env'];

async function get(env: Env, person: string, path: string, headers: Record<string, string> = {}): Promise<Response> {
  const cookie = [await session(env, person), headers.cookie].filter(Boolean).join('; ');
  return browse(env, path, { redirect: 'manual', headers: { ...headers, cookie } });
}
async function html(env: Env, person: string, path: string, headers: Record<string, string> = {}): Promise<string> {
  const res = await get(env, person, path, headers);
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}
const huntCookie = (hunt: string) => ({ cookie: `${HUNT_COOKIE}=${hunt}` });
/** Today's rows: p_3 is judged in Mom & Dad's hunt alone, so its row is on their Today and not the owner's. */
const momsToday = (page: string) => /id="r-p_3"/.test(page);
const lastChosen = (made: Made, person: string, hunt: string | null) => made.raw.prepare(`UPDATE people SET last_hunt = ? WHERE id = ?`).run(hunt, person);

test('a list\'s hint names the hunt it shows', async () => {
  const { env } = await twoHunts();
  assert.equal(momsToday(await html(env, OWNER, '/')), false, 'without one, the owner\'s own');
  const page = await html(env, OWNER, `/?c=${MOMS}`);
  assert.ok(momsToday(page), 'Mom & Dad\'s Today: their verdicts\' rows');
  assert.match(page, /<main class="main" data-hunt="h_mom0000000"/);
});

test('then the cookie, then last chosen, then the hunt that is for them', async () => {
  const made = await twoHunts();
  const { env } = made;
  assert.ok(momsToday(await html(env, OWNER, '/', huntCookie(MOMS))), 'the cookie alone');
  assert.equal(momsToday(await html(env, OWNER, `/?c=${OWNER_HUNT}`, huntCookie(MOMS))), false, 'a hint before the cookie');
  lastChosen(made, OWNER, MOMS);
  assert.ok(momsToday(await html(env, OWNER, '/')), 'last chosen alone');
  assert.equal(momsToday(await html(env, OWNER, '/', huntCookie(OWNER_HUNT))), false, 'the cookie before last chosen');
  lastChosen(made, OWNER, null);
  assert.equal(momsToday(await html(env, OWNER, '/')), false, 'none of them: the hunt that is for them');
});

test('a hint, a cookie or a last chosen naming a hunt they aren\'t in is passed over', async () => {
  const made = await threeHunts();
  const { env, raw } = made;
  // Lisa's welcome names the hunt's crew, the owner among them as Lisa's helper: not what this is about.
  raw.prepare(`UPDATE people SET welcomed_at = 1 WHERE id = ?`).run(LISA);
  const own = await html(env, LISA, '/');
  assert.match(own, /<main class="main" data-hunt="h_lisa000000"/, 'Lisa\'s first hunt is Lisa\'s own');
  for (const [what, path, headers] of [['a hint', `/?c=${OWNER_HUNT}`, {}], ['a cookie', '/', huntCookie(OWNER_HUNT)]] as const) {
    const page = await html(env, LISA, path, headers);
    assert.match(page, /<main class="main" data-hunt="h_lisa000000"/, what);
    assert.doesNotMatch(page, new RegExp(String.raw`${OWNER_HUNT}|Lena`), `${what}: nothing of the owner's hunt`);
  }
  lastChosen(made, LISA, OWNER_HUNT);
  const page = await html(env, LISA, '/');
  assert.match(page, /<main class="main" data-hunt="h_lisa000000"/, 'a last chosen');
  assert.doesNotMatch(page, new RegExp(String.raw`${OWNER_HUNT}|Lena`), 'a last chosen: nothing of the owner\'s hunt');
});

test('a hunt\'s own page follows its hint, and moves nothing', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  await savePreferences(env, { person: MOM, hunt: MOMS }, 'Mom & Dad want a garden.', Date.now() - 1000);
  const res = await get(env, OWNER, `/guidance?c=${MOMS}`, huntCookie(OWNER_HUNT));
  assert.equal(res.status, 200);
  assert.equal(res.headers.getSetCookie().filter((c) => c.startsWith(HUNT_COOKIE)).length, 0, 'it sets no cookie');
  const page = await res.text();
  assert.match(page, /Mom &amp; Dad want a garden\./, 'Mom & Dad\'s guidance');
  assert.match(page, /<main class="main" data-hunt="h_mom0000000"/);
  // The rail is the shown hunt's, the owner's: their taste is taught, so the rail says nothing beside
  // Teach it your taste; Mom & Dad's is not, and would say how far it has come.
  assert.match(page, /data-tab="taste">Teach it your taste<\/a>/, 'the rail is the owner\'s');
  assert.deepEqual({ ...(raw.prepare(`SELECT last_hunt FROM people WHERE id = ?`).get(OWNER) as object) }, { last_hunt: null }, 'last chosen is as it was');
});

test('a hunt\'s own page keeps its hunt on main and on its links', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  const theirs = { person: MOM, hunt: MOMS };
  for (const [i, text] of ['One.', 'Two.', 'Three.', 'Four.'].entries()) await savePreferences(env, theirs, text, Date.now() - 10_000 + i);
  await savePreferences(env, { person: OWNER, hunt: OWNER_HUNT }, 'The owner\'s own.', Date.now() - 5_000);
  add(raw, 'proposals', { id: 'pr_mg', at: 1, diff: '+ A garden', rationale: 'r', kind: 'preferences', text: 'A garden.', base_version: null, hunt_id: MOMS });
  const versions = (raw.prepare(`SELECT version FROM preferences WHERE hunt_id = ? ORDER BY version`).all(MOMS) as Array<{ version: number }>).map((r) => r.version);
  const page = await html(env, OWNER, `/guidance?c=${MOMS}`, huntCookie(OWNER_HUNT));
  for (const v of versions) assert.ok(page.includes(`href="/guidance/v/${v}?c=${MOMS}"`), `version ${v}'s link names the hunt`);
  assert.ok(page.includes(`href="/guidance/s/pr_mg?c=${MOMS}"`), 'the suggestion\'s link names the hunt');
  assert.equal((await get(env, OWNER, `/guidance/s/pr_mg?c=${MOMS}`, huntCookie(OWNER_HUNT))).status, 200, 'a suggestion opens');
  const third = await html(env, OWNER, `/guidance/v/${versions[2]}?c=${MOMS}`, huntCookie(OWNER_HUNT));
  assert.match(third, /<main class="main" data-hunt="h_mom0000000"/);
  const form = /<form method="post" action="(\/guidance\/v\/[^"]+)">([\s\S]*?)<\/form>/.exec(third)!;
  const fields = new URLSearchParams([...form[2]!.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, m[2]!]));
  const res = await browse(env, form[1]!.replace(/&amp;/g, '&'), { method: 'POST', body: fields, redirect: 'manual', headers: { cookie: `${await session(env)}; ${HUNT_COOKIE}=${OWNER_HUNT}` } });
  assert.equal(res.status, 303, await res.clone().text());
  const newest = (hunt: string) => (raw.prepare(`SELECT text FROM preferences WHERE hunt_id = ? ORDER BY version DESC LIMIT 1`).get(hunt) as { text: string }).text;
  assert.equal(newest(MOMS), 'Three.', 'Mom & Dad\'s version 3 is in use again');
  assert.equal(newest(OWNER_HUNT), 'The owner\'s own.', 'the owner\'s guidance is as it was');
});

test('a list\'s links to a hunt\'s own pages name the hunt it shows', async () => {
  // A hunt's own page whose address names no hunt is drawn for the cookie's, which a list
  // in another window may have written since this one was drawn. So Today's tasks, Settings' rows and the rail's foot
  // name the hunt the list shows, and each opens that hunt's page wherever the cookie points.
  const { env, raw } = await twoHunts();
  raw.prepare(`INSERT INTO proposals (id, at, diff, rationale, kind, text, base_version, hunt_id) VALUES ('pr_m', 1000, '+ x', 'A garden.', 'preferences', 'x', 2, ?)`).run(MOMS);
  const OWN = /href="(\/(?:guidance|search|taste|judges|notifications)(?:\/[^"?]*)?(?:\?[^"]*)?)"/g;
  const links = (page: string) => [...page.matchAll(OWN)].map((m) => new URL(m[1]!.replace(/&amp;/g, '&'), 'https://house.invalid'));
  for (const path of ['/', '/settings']) {
    const found = links(await html(env, OWNER, `${path}?c=${MOMS}`, { ...huntCookie(OWNER_HUNT), 'sec-fetch-site': 'same-origin' }));
    for (const want of ['/guidance', '/search', '/taste', '/judges']) assert.ok(found.some((u) => u.pathname === want), `${path}: a link to ${want}`);
    for (const u of found) assert.equal(u.searchParams.get('c'), MOMS, `${path}: ${u.pathname}${u.search}`);
  }
  assert.ok(links(await html(env, OWNER, `/?c=${MOMS}`, huntCookie(OWNER_HUNT))).some((u) => u.pathname === '/guidance/s/pr_m'), 'Today\'s suggestion');
  // Someone in one hunt: no hunt in any link, as before.
  for (const path of ['/', '/settings']) for (const u of links(await html(env, MOM, path))) assert.equal(u.search, '', `Mom: ${u.pathname}${u.search}`);
});

test('a list\'s hint from another site is passed over', async () => {
  const { env } = await twoHunts();
  for (const site of ['cross-site', 'same-site']) {
    assert.equal(momsToday(await html(env, OWNER, `/?c=${MOMS}`, { ...huntCookie(OWNER_HUNT), 'sec-fetch-site': site })), false, site);
  }
  for (const site of ['same-origin', 'none', null]) {
    assert.ok(momsToday(await html(env, OWNER, `/?c=${MOMS}`, { ...huntCookie(OWNER_HUNT), ...(site ? { 'sec-fetch-site': site } : {}) })), String(site));
  }
});

test('two hunts of one name are told apart', async () => {
  const { env, raw } = await threeHunts();
  raw.prepare(`UPDATE hunts SET name = 'LISA' WHERE id = ?`).run(MOMS);   // the same name, after case folding
  const who = (await whoIs(env, OWNER))!;
  assert.equal(shortName(who, MOMS), 'LISA', 'the first in their order keeps its name');
  assert.equal(shortName(who, LISAS), 'Lisa 2', 'the second reads " 2" after it');
  assert.equal(homesOf(who, LISAS), 'Lisa 2’s homes');
});

test('main says it is a list, and that its reader has two or more', async () => {
  const { env } = await twoHunts();
  const main = async (person: string, path: string) => /<main [^>]*>/.exec(await html(env, person, path))![0];
  for (const path of ['/', '/settings']) assert.match(await main(OWNER, path), / data-list[ >]/, path);
  assert.doesNotMatch(await main(OWNER, '/p/p_1'), / data-list[ >]/, 'a home\'s page is no list');
  assert.match(await main(OWNER, '/'), / data-several[ >]/, 'the owner is in two');
  for (const path of ['/', '/p/p_1', '/settings']) assert.doesNotMatch(await main(MOM, path), / data-(several|list)[ >=]/, `Mom, in one: ${path}`);
});

test('someone in one hunt sees one page whatever the hint', async () => {
  const { env } = await twoHunts();
  const same = (page: string) => page.replace(/nonce="[0-9a-f]+"/g, 'nonce=""').replace(/data-(loaded|drawn)="\d+"/g, 'data-$1=""').replace(/name="through" value="\d+"/g, 'name="through" value=""');
  const plain = same(await html(env, MOM, '/'));
  assert.equal(same(await html(env, MOM, `/?c=${OWNER_HUNT}`)), plain, 'a hint for a hunt they aren\'t in');
  assert.equal(same(await html(env, MOM, '/', huntCookie(OWNER_HUNT))), plain, 'a cookie for one');
});

test('the words for a hunt, from the reader\'s side', async () => {
  const { env, raw } = await twoHunts();
  const [owners, moms] = [await crewOf(env, OWNER_HUNT), await crewOf(env, MOMS)];
  const words = (who: Who, hunt: string) => [isYours(who, hunt), shortName(who, hunt), homesOf(who, hunt), forName(who, hunt)];
  const owner = (await whoIs(env, OWNER))!;
  assert.deepEqual(words(owner, OWNER_HUNT), [true, 'Yours', 'your homes', 'you']);
  assert.deepEqual(words(owner, MOMS), [false, 'Mom & Dad', 'Mom & Dad’s homes', 'Mom & Dad']);
  assert.deepEqual([withWhom(owners, OWNER), withWhom(moms, OWNER)], ['Just you', 'Mom, Dad and you']);
  assert.deepEqual([whoseLine(owner, owners), whoseLine(owner, moms)], ['For you. Just you.', 'You help. Mom, Dad and you.']);
  const mom = (await whoIs(env, MOM))!;
  assert.deepEqual(words(mom, MOMS), [true, 'Yours', 'your homes', 'you']);
  assert.equal(whoseLine(mom, moms), 'For you. Dad, Lena and you.');
  // Two hunts for them: neither is "Yours".
  raw.prepare(`UPDATE members SET for_them = 1 WHERE hunt_id = ? AND person_id = ?`).run(MOMS, OWNER);
  const both = (await whoIs(env, OWNER))!;
  assert.deepEqual(words(both, OWNER_HUNT), [false, 'Lena&Tom', 'Lena&Tom’s homes', 'Lena&Tom']);
  assert.deepEqual(words(both, MOMS), [false, 'Mom & Dad', 'Mom & Dad’s homes', 'Mom & Dad']);
  assert.equal(whoseLine(both, moms), 'For you. Mom, Dad and you.');
  void DAD;
});
