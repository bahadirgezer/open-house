// Which hunt a home opens in, and what follows it.
// A home's page for someone in two or more hunts is drawn for its panel's hunt: the address's `c` when
// it names one of theirs; else the hunt the page shows them when that hunt has the home (inside its
// search, or answered or noted there); else the first, in the reader's order of hunts, where someone answered or
// noted it; else the first whose search has it; else the shown hunt. Never by verdict. The rail, its
// badge, the switch and the cookie stay the shown hunt's.
//
// The homes: twoHunts' p_1 to p_3 (2800, € 400.000), all inside the owner's search (the seed's: 2800, 2801 and 2000,
// up to € 510.000). Mom & Dad's search: 2800 and 2811, up to € 450.000. p_4 asks € 480.000 in 2800, and
// Mom & Dad's judge called it an opportunity before the search moved: above their price, inside the
// owner's. p_5 and p_6 are in 2811: outside the owner's area, inside Mom & Dad's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, HOUR, LISA, LISAS, MOM, MOMS, threeHunts, twoHunts } from '../lib/hunts-fixture.ts';
import { browse, INPUT, seedPlaces, session, T0, type Made } from '../lib/testdb.ts';
import { PUBLIC, type Place } from '../lib/places.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { HUNT_COOKIE } from '../shown.ts';
import { LIVE, TABS } from '../lib/html.ts';
import { PLACE_SCRIPT } from '../map/place-client.ts';
import { addressKey, addressParts } from '../lib/address.ts';
import { addressPath, buildingOf } from '../lib/fold.ts';
import { setUserStatus } from '../store.ts';
import { holdsReads } from './strip.ts';

type Env = Made['env'];
const SEARCH = { types: ['house', 'apartment'], postcodes: ['2800', '2811'], price_min: null, price_max: 450_000, bedrooms_min: null };
const MECHELEN = { lat: 51.029, lon: 4.481 };
/** Mom & Dad's one place, its stations Aarschot and Tienen: a home's map draws its line to the nearer, Aarschot, and
 *  names it. */
const THEIR_STATIONS: Place[] = [{ id: 'pl_ourtrain', name: 'Station', limitKm: null, added: 1, points: PUBLIC.filter((p) => p.key === 'aarschot' || p.key === 'tienen') }];
/** Whether a map's line goes to Aarschot station: its drawing's ways, as the page's script reads them. Its name doesn't
 *  say where its lines go; its note names the places, not their stations. */
const AARSCHOT = PUBLIC.find((p) => p.key === 'aarschot')!;
const toAarschot = (html: string) => (JSON.parse(/data-map="([^"]*)"/.exec(html)![1]!.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')) as
  { feat: { ways: Array<{ at: [number, number] }> } }).feat.ways.some((w) => w.at[0] === AARSCHOT.lat && w.at[1] === AARSCHOT.lon);

/** The fixture's hunts, with p_4 to p_6, Mom & Dad's search, and their opportunity on p_4. */
async function world(base: () => Promise<Made> = twoHunts): Promise<Made> {
  const made = await base();
  const { raw } = made;
  const house = (id: string, postcode: string, price: number) => add(raw, 'properties', { id, postcode, price, bedrooms: 3, type: 'house', status: 'for_sale',
    first_seen: T0 - HOUR, last_seen: T0 - HOUR });
  house('p_4', '2800', 480_000);
  house('p_5', '2811', 300_000);
  house('p_6', '2811', 300_000);
  add(raw, 'scopes', { at: T0, author: 'him', json: JSON.stringify(SEARCH), hunt_id: MOMS, person_id: MOM });
  add(raw, 'verdicts', { id: 'p_4:r_m:assess:moms', hunt_id: MOMS, property_id: 'p_4', run_id: 'r_m', at: T0 - HOUR, stage: 'assess', tier: 'opportunity', score: 91,
    why: 'MOMS', input_hash: INPUT.hash, judge_version: 'jv-moms', models: 'test' });
  return made;
}

/** The request as the reader's browser sends it from this site: their session, and the device's hunt when `hunt` names one. */
async function headers(env: Env, person: string, hunt?: string, live = false): Promise<Record<string, string>> {
  return { cookie: `${await session(env, person)}${hunt ? `; ${HUNT_COOKIE}=${hunt}` : ''}`, 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) };
}
async function html(env: Env, person: string, path: string, o: { hunt?: string; live?: boolean } = {}): Promise<string> {
  const res = await browse(env, path, { headers: await headers(env, person, o.hunt, o.live) });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
}

const mainOf = (page: string) => /<main class="main" data-hunt="([^"]*)"/.exec(page)?.[1] ?? null;
/** The hunt every form of the home names, the rail's switch's aside. */
const formsOf = (page: string) => [...page.matchAll(/<form[^>]*\baction="(\/p\/[^"]+)"[^>]*>[\s\S]*?<\/form>/g)]
  .map((m) => ({ action: m[1]!, hunt: /name="hunt" value="([^"]*)"/.exec(m[0])?.[1] ?? null }));
/** The hunt each part of the home names: all but Same home?'s, whose ads are every hunt's (the line under the
 *  address and the ads), which name none for anyone. */
const partsOf = (page: string) => [...page.matchAll(/id="([a-z]+)-[^"]*" data-part data-home="[^"]*"(?: data-was="[^"]*")?(?: data-hunt="([^"]*)")?/g)]
  .filter((m) => !['sameline', 'ads'].includes(m[1]!)).map((m) => m[2] ?? null);
const badgeOf = (page: string) => {
  const m = /<b class="tbadge" id="tab-unread" data-part(?: data-hunt="[^"]*")?>(?:<span class="vh">, <\/span>(\d+)<span class="vh"> unread<\/span>)?<\/b>/.exec(page);
  assert.ok(m, 'the rail has Today\'s badge');
  return Number(m[1] ?? 0);
};

test('a bare link opens in the app\'s hunt when it has the home, and says so in its address', async () => {
  const { env } = await world();
  // The owner's app shows Mom & Dad's, whose search has p_1: Mom & Dad's panel. Shown their own, their own.
  const theirs = await html(env, OWNER, '/p/p_1', { hunt: MOMS });
  assert.equal(mainOf(theirs), MOMS, 'the panel is Mom & Dad\'s');
  assert.match(theirs, /<title>[^<]* · Mom &amp; Dad<\/title>/, 'the title ends with its short name');
  assert.ok(formsOf(theirs).length >= 3 && formsOf(theirs).every((f) => f.hunt === MOMS), 'every form of the home names Mom & Dad\'s');
  const own = await html(env, OWNER, '/p/p_1');
  assert.equal(mainOf(own), OWNER_HUNT);
  assert.match(own, /<title>[^<]* · Yours<\/title>/);
  // The page's script writes the panel's hunt into a home's address that names none, or names another:
  // a hint for a hunt they aren't in, or none of theirs, is put right, so a copied address says what the page is.
  assert.ok(TABS.includes(`if(mine&&/^\\/p\\/[A-Za-z0-9_-]+$/.test(location.pathname)){const u=new URL(location.href);if(u.searchParams.get('c')!==mine){u.searchParams.set('c',mine);
try{history.replaceState(history.state,'',u.pathname+u.search+u.hash);document.dispatchEvent(new CustomEvent('shown',{detail:false}))}catch(e){}}}`),
  'on a home\'s own page, in place, as no step of its own');
});

test('else in a hunt where someone answered or noted it, before one whose search has it', async () => {
  // The owner's app shows their own hunt, whose area p_5 is outside. Lisa answered it in
  // Lisa's; Mom & Dad's, earlier in the owner's order, has it inside its search. Lisa's panel opens.
  const { env, raw } = await world(threeHunts);
  add(raw, 'reactions', { property_id: 'p_5', at: T0, thumb: 1, hunt_id: LISAS, person_id: LISA });
  add(raw, 'notes', { property_id: 'p_6', at: T0, body: 'Ask about the roof.', hunt_id: LISAS, person_id: LISA });
  assert.equal(mainOf(await html(env, OWNER, '/p/p_5')), LISAS, 'answered there');
  assert.equal(mainOf(await html(env, OWNER, '/p/p_6')), LISAS, 'noted there');
  // An answer taken back no longer holds it, nor a note removed: then the search that has it.
  raw.prepare(`UPDATE reactions SET undone_at = ? WHERE property_id = 'p_5'`).run(T0 + 1);
  raw.prepare(`UPDATE notes SET removed_at = ? WHERE property_id = 'p_6'`).run(T0 + 1);
  assert.equal(mainOf(await html(env, OWNER, '/p/p_5')), MOMS, 'the first whose search has it');
  assert.equal(mainOf(await html(env, OWNER, '/p/p_6')), MOMS);
});

test('never by verdict', async () => {
  // Mom & Dad's judge called p_4 an opportunity; it is above their price now, and nobody answered it.
  // The owner's app shows Mom & Dad's: it opens in the owner's own hunt, whose search has it.
  const { env } = await world();
  const page = await html(env, OWNER, '/p/p_4', { hunt: MOMS });
  assert.equal(mainOf(page), OWNER_HUNT);
  assert.match(page, /above their price, up to € 450\.000/);
});

test('outside every search, the shown hunt opens and explains why', async () => {
  const { env, raw } = await world();
  add(raw, 'properties', { id: 'p_9', postcode: '2018', price: 900_000, bedrooms: 3, type: 'house', status: 'for_sale', first_seen: T0, last_seen: T0 });
  const outside = await html(env, OWNER, '/p/p_9', { hunt: MOMS });
  assert.equal(mainOf(outside), MOMS);
  assert.match(outside, /Not in Mom &amp; Dad’s search/);
  assert.match(outside, /outside their area, Mechelen and Hombeek/);
});

test('a home\'s hint names its panel, never the page\'s hunt', async () => {
  // The cookie on the owner's hunt, the address naming Mom & Dad's.
  const { env } = await world();
  // Today's badge is the shown hunt's. The owner's has p_1 unread, Mom & Dad's nothing; p_2's page for Mom
  // & Dad's, which leaves p_1 unread, has the owner's count. (Opening p_1 reads it in both: then both are 0.)
  const ownBadge = badgeOf(await html(env, OWNER, `/?c=${OWNER_HUNT}`));
  const theirBadge = badgeOf(await html(env, OWNER, '/?c=h_mom0000000'));
  assert.notEqual(ownBadge, theirBadge, 'the two hunts\' badges differ, so the test can tell them apart');
  assert.equal(badgeOf(await html(env, OWNER, '/p/p_2?c=h_mom0000000', { hunt: OWNER_HUNT })), ownBadge, 'Today\'s badge is the owner\'s hunt\'s');
  const page = await html(env, OWNER, '/p/p_1?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.equal(mainOf(page), MOMS, 'the panel, and every tap\'s hunt, Mom & Dad\'s');
  assert.ok(formsOf(page).length >= 3 && formsOf(page).every((f) => f.hunt === MOMS), 'Mom & Dad\'s forms');
  assert.ok(partsOf(page).length >= 4 && partsOf(page).every((h) => h === MOMS), 'every part says Mom & Dad\'s');
  assert.match(page, /<p class="tierline"><span class="t maybe">Maybe<\/span><span>50 of 100 from Mom &amp; Dad’s judge/, 'Mom & Dad\'s verdict');
  assert.match(page, /<title>[^<]* · Mom &amp; Dad<\/title>/, 'the title, the panel\'s');
  assert.doesNotMatch(page, /New opportunity, pushed/, 'the owner\'s news is not on Mom & Dad\'s panel');
  // The rail is the shown hunt's: whose homes the lists show, the switch toward Mom & Dad's, the owner's badge.
  assert.match(page, /<div class="rh"><p>Your homes<\/p><form method="post" action="\/switch" class="switch" data-said="Switch to Mom &amp; Dad"/);
});

test('both redraws keep the panel\'s hunt', async () => {
  // A refused tap's refetch and the 30-minute redraw: /p/<id> with x-live, the page's c on it.
  const { env } = await world();
  for (const path of ['/p/p_1?c=h_mom0000000', '/p/p_1?back=%2Fp%2Fp_1%3Fc%3Dh_mom0000000&c=h_mom0000000']) {
    const reply = await html(env, OWNER, path, { hunt: OWNER_HUNT, live: true });
    const named = [...reply.matchAll(/name="hunt" value="([^"]*)"/g)].map((m) => m[1]);
    assert.ok(named.length >= 3 && named.every((h) => h === MOMS), `${path}: every form Mom & Dad's`);
    assert.ok(partsOf(reply).every((h) => h === MOMS), `${path}: every part Mom & Dad's`);
  }
  // Without a c, the redraw is the panel's by its own order, not the cookie's: p_4 is above Mom & Dad's price.
  const bare = await html(env, OWNER, '/p/p_4', { hunt: MOMS, live: true });
  assert.ok([...bare.matchAll(/name="hunt" value="([^"]*)"/g)].every((m) => m[1] === OWNER_HUNT), 'the owner\'s, where the page opened');
});

test('Same home?\'s reply on Mom & Dad\'s panel keeps Mom & Dad\'s forms', async () => {
  // Not this home, on p_1's page drawn for Mom & Dad's, for an ad that is p_2's now: nothing changes,
  // and the reply redraws the panel. The cookie names the owner's hunt.
  const { env, raw } = await world();
  add(raw, 'listings', { key: 'site-a:2', property_id: 'p_2', source: 'site-a', source_id: '2', url: 'https://www.site-a.test/2', data: '{}', hash: 'h2', row_hash: 'r2',
    price: 400_000, first_seen: T0, last_seen: T0 });
  const res = await browse(env, '/p/p_1/separate', { method: 'POST', body: new URLSearchParams({ listing: 'site-a:2', home: 'p_1', hunt: MOMS, shown: '' }),
    headers: await headers(env, OWNER, OWNER_HUNT, true) });
  assert.equal(res.status, 200);
  const reply = await res.text();
  const named = [...reply.matchAll(/name="hunt" value="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(named.length >= 3 && named.every((h) => h === MOMS), 'the panel it redraws is Mom & Dad\'s');
  // A hunt the owner isn't in is never drawn: the page's hunt instead.
  const other = await browse(env, '/p/p_1/separate', { method: 'POST', body: new URLSearchParams({ listing: 'site-a:2', home: 'p_1', hunt: 'h_nobody0000', shown: '' }),
    headers: await headers(env, OWNER, OWNER_HUNT, true) });
  assert.equal(other.status, 200);
  assert.ok([...(await other.text()).matchAll(/name="hunt" value="([^"]*)"/g)].every((m) => m[1] === OWNER_HUNT));
});

test('Today\'s badge names the hunt it counts, and a reply\'s is taken only where the rail counts that hunt', async () => {
  const { env } = await world();
  // The rail counts the shown hunt's: on Mom & Dad's panel, the owner's hunt shown, the owner's.
  const page = await html(env, OWNER, '/p/p_2?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.match(page, new RegExp(String.raw`<b class="tbadge" id="tab-unread" data-part data-hunt="${OWNER_HUNT}">`));
  // Mark as read on a panel: the reply's badge counts the panel's hunt, and says so, whatever the cookie names,
  // since the tab may show another hunt than the cookie; with the read bar it answers.
  for (const [hunt, shown] of [[MOMS, OWNER_HUNT], [OWNER_HUNT, OWNER_HUNT], [MOMS, MOMS], [OWNER_HUNT, MOMS]] as const) {
    const res = await browse(env, '/p/p_1/read', { method: 'POST', body: new URLSearchParams({ to: 'read', back: `/p/p_1?c=${hunt}`, home: 'p_1', hunt }),
      headers: await headers(env, OWNER, shown, true) });
    assert.equal(res.status, 200);
    const reply = await res.text();
    assert.match(reply, new RegExp(`<b class="tbadge" id="tab-unread" data-part data-hunt="${hunt}">`), `${hunt}'s reply, ${shown} in the cookie`);
    assert.ok(reply.includes('<span class="acts" id="rd-p_1"'), `${hunt}'s reply: the read bar it answers`);
  }
  // The page's script takes a part only when it names the hunt the page's own names (LIVE keep): a badge
  // counted for another hunt than its rail's is left as it is.
  assert.ok(LIVE.includes(`if(o&&(o.getAttribute('data-hunt')||'')!==(n.getAttribute('data-hunt')||''))return;got[n.id]=n`));
  // Someone in one hunt: the badge names none.
  assert.match(await html(env, MOM, '/'), /<b class="tbadge" id="tab-unread" data-part>/);
});

test('a merged home keeps its hint', async () => {
  const { env, raw } = await world();
  add(raw, 'properties', { id: 'p_7', postcode: '2800', price: 400_000, status: 'for_sale', first_seen: T0, last_seen: T0, merged_into: 'p_1' });
  const to = async (path: string) => {
    const res = await browse(env, path, { redirect: 'manual', headers: await headers(env, OWNER) });
    assert.equal(res.status, 303, path);
    return new URL(res.headers.get('location')!, 'https://x.invalid');
  };
  const pushed = await to('/p/p_7?c=h_mom0000000&via=push');
  assert.equal(pushed.pathname, '/p/p_1');
  assert.equal(pushed.searchParams.get('c'), MOMS);
  assert.equal(pushed.searchParams.get('via'), 'push');
  const odd = await to('/p/p_7?c=..%2Fx');
  assert.equal(`${odd.pathname}${odd.search}`, '/p/p_1', 'a c that is no hunt\'s id is left behind');
});

test('list rows carry their hunt', async () => {
  const { env } = await world();
  const own = await html(env, OWNER, '/all');
  const rows = [...own.matchAll(/<a href="(\/all\?p=[^"]+)"/g)].map((m) => m[1]!);
  assert.ok(rows.length >= 3 && rows.every((h) => h.endsWith(`&amp;c=${OWNER_HUNT}`)), `each row: ${rows.join(' ')}`);
  const sorts = [...own.matchAll(/href="(\/all\?[^"]*sort=[^"]*)"/g)].map((m) => m[1]!);
  assert.ok(sorts.length >= 3 && sorts.every((h) => h.includes(`c=${OWNER_HUNT}`)), `each sort: ${sorts.join(' ')}`);
  assert.match(own, new RegExp(String.raw`<input type="hidden" name="c" value="${OWNER_HUNT}">`), 'the filters\' form');
  assert.match(await html(env, OWNER, '/all?page=2'), new RegExp(String.raw`href="/all\?c=${OWNER_HUNT}">Previous`), 'the pager');
  const today = await html(env, OWNER, '/');
  const todays = [...today.matchAll(/<a href="(\/\?p=[^"]+)"/g)].map((m) => m[1]!);
  assert.ok(todays.length >= 1 && todays.every((h) => new RegExp(String.raw`^/\?p=p_\d&amp;c=${OWNER_HUNT}$`).test(h)), `Today's rows: ${todays.join(' ')}`);
  // Someone in one hunt: addresses that name none.
  const mom = await html(env, MOM, '/all');
  assert.doesNotMatch(mom, /[?&;]c=h_/, 'Mom\'s hold none');
});

test('the panel\'s links carry the panel\'s hunt', async () => {
  const { env, raw } = await world();
  for (const id of ['p_1', 'p_2']) add(raw, 'steps', { hunt_id: MOMS, property_id: id, step: 'watching', person_id: MOM, at: T0 });
  const page = await html(env, OWNER, '/p/p_1?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.match(page, /<a class="gd" href="\/guidance\?c=h_mom0000000">What Mom &amp; Dad’s judge looks for/);
  assert.match(page, /<a class="btn line" href="\/compare\?a=p_1&amp;b=p_2&amp;c=h_mom0000000">Side by side with /);
});

test('the place map follows the panel', async () => {
  const { env, raw } = await world();
  raw.prepare(`UPDATE properties SET lat = ? + (CAST(substr(id, 3) AS INTEGER) * 0.001), lon = ? WHERE id IN ('p_1', 'p_2', 'p_3', 'p_4')`).run(MECHELEN.lat, MECHELEN.lon);
  await seedPlaces(env, MOMS, THEIR_STATIONS);
  const map = await html(env, OWNER, '/p/p_1/map?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.ok(toAarschot(map), 'Mom & Dad\'s station');
  assert.ok(!toAarschot(await html(env, OWNER, '/p/p_1/map', { hunt: OWNER_HUNT })), 'and not on the owner\'s panel');
  const links = [...map.matchAll(/href="(\/p\/p_1[^"]*)"/g)].map((m) => m[1]!);
  assert.ok(links.length >= 3 && links.every((h) => h.includes('c=h_mom0000000')), `every link of the map: ${links.join(' ')}`);
  const others = async (c: string) => (await (await browse(env, `/p/p_1/others?c=${c}`, { headers: await headers(env, OWNER, OWNER_HUNT) })).json() as { cards: Record<string, string> }).cards;
  const theirs = await others(MOMS);
  assert.deepEqual(Object.keys(theirs).sort(), ['p_2', 'p_3', 'p_4'], 'Mom & Dad\'s homes round it');
  assert.ok(Object.entries(theirs).every(([id, card]) => card.includes(`href="/p/${id}?c=h_mom0000000"`)), 'each opens in Mom & Dad\'s, as a row of their list');
  assert.deepEqual(Object.keys(await others(OWNER_HUNT)), ['p_2'], 'the owner\'s');
  // With script, the opened map keeps its view in its address (map/place-client.ts addr), and the hunt with it.
  assert.match(PLACE_SCRIPT, /if \(open && HUNT\) q\.set\('c', HUNT\);/);
  // On the home's page, the figure's links name the panel's hunt.
  const home = await html(env, OWNER, '/p/p_1?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.match(home, /<a class="btn2" href="\/p\/p_1\/map\?c=h_mom0000000">/, 'Open the map');
  assert.ok(home.includes('/p/p_1/others?c=h_mom0000000'), 'the homes round it, for the wider view');
  const layers = [...home.matchAll(/<nav class="sw" aria-label="Map layer">([\s\S]*?)<\/nav>/g)].flatMap((m) => [...m[1]!.matchAll(/href="([^"]+)"/g)].map((h) => h[1]!));
  assert.ok(layers.length === 3 && layers.every((h) => h.includes('c=h_mom0000000')), `each layer: ${layers.join(' ')}`);
});

test('a list\'s hunt is never remembered', async () => {
  const { env } = await world();
  const res = await browse(env, '/all?tier=opportunity&c=h_mom0000000', { headers: await headers(env, OWNER) });
  assert.equal(res.status, 200);
  const kept = res.headers.getSetCookie().find((c) => c.startsWith('house_all='));
  assert.ok(kept && !/c%3D|c=h_/.test(kept.split(';')[0]!), `the filters remembered: ${kept}`);
  const back = await browse(env, `/all?last=1&c=${OWNER_HUNT}`, { redirect: 'manual', headers: { ...(await headers(env, OWNER)), cookie: `${(await headers(env, OWNER)).cookie}; ${kept!.split(';')[0]}` } });
  assert.equal(back.headers.get('location'), `/all?tier=opportunity&c=${OWNER_HUNT}`, 'the tab\'s hunt, on the filters remembered');
  // The map's own cookie keeps the view and the filters, never the hunt.
  const remember = /function tabRemember\(a\) \{([\s\S]*?)\n\}/.exec(PLACE_SCRIPT)?.[1] ?? '';
  assert.match(remember, /\.delete\('c'\)/, 'house_map holds no c');
});

test('a hint for a hunt they aren\'t in', async () => {
  // Lisa, in Lisa's and Mom & Dad's, opens a link that names the owner's hunt: one sentence says so, and the
  // panel is the first that has the home: Lisa's has nothing of p_1; Mom & Dad's search has it.
  const { env } = await world(threeHunts);
  const page = await html(env, LISA, `/p/p_1?c=${OWNER_HUNT}`);
  assert.match(page, /<p class="elsewhere">This link was shared from someone else’s house hunt\. You see your own\.<\/p>/);
  assert.equal(mainOf(page), MOMS);
  assert.ok(!page.includes(OWNER_HUNT), 'nothing of the hunt it named, its id neither');
});

test('someone in one hunt: the page names no hunt, and nothing of huntsOfHome is read', async () => {
  const made = await world();
  let read = 0;
  made.between((sql) => holdsReads([MOMS], 'p_1').slice(0, 5).some((r) => r.sql === sql) || /hunt_id IN \('h_/.test(sql), async () => { read++; }, 1);
  const page = await html(made.env, MOM, '/p/p_1');
  assert.equal(read, 0, 'no read of what each hunt holds');
  assert.doesNotMatch(/<main[^>]*>/.exec(page)![0], /data-several/);
  assert.ok([...page.matchAll(/(?:href|value)="([^"]*)"/g)].every((m) => !/[?&;]c=h_/.test(m[1]!)), 'no link or form names a hunt');
  assert.match(page, /<a class="gd" href="\/guidance">/);
  assert.doesNotMatch(page, /<title>[^<]* · /);
});

test('each read is led by hunt_id', async () => {
  const { raw } = await world(threeHunts);
  const firstColumn = (index: string) => (raw.prepare(`PRAGMA index_info(${JSON.stringify(index)})`).all() as Array<{ seqno: number; name: string }>).find((c) => c.seqno === 0)?.name;
  const reads = holdsReads([OWNER_HUNT, MOMS, LISAS], 'p_1');
  assert.equal(reads.length, 6, 'five reads of what the hunts hold, and the home\'s row');
  // The newest search: each hunt's newest version, by the hunt-led index, then its row by its key.
  const newest = (raw.prepare(`EXPLAIN QUERY PLAN ${reads[4]!.sql}`).all(...(reads[4]!.args as never[])) as Array<{ detail: string }>).map((r) => r.detail);
  assert.ok(['SEARCH s USING INTEGER PRIMARY KEY (rowid=?)', 'CORRELATED SCALAR SUBQUERY 1', 'SEARCH scopes USING COVERING INDEX scopes_hunt (hunt_id=?)'].every((d) => newest.includes(d)), newest.join(' | '));
  for (const { sql, args } of reads.slice(0, 5)) {
    const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail);
    const tables = plan.filter((d) => /^(SEARCH|SCAN) (verdicts|reactions|notes|steps|scopes|s)\b/.test(d));
    assert.ok(tables.length >= 1, `${sql}: ${plan.join(' | ')}`);
    for (const d of tables) {
      // The newest search: its row by its key (scopes.version is the rowid), which the hunt-led read found.
      if (d === 'SEARCH s USING INTEGER PRIMARY KEY (rowid=?)' && plan.includes('SEARCH scopes USING COVERING INDEX scopes_hunt (hunt_id=?)')) continue;
      const index = /USING (?:COVERING )?INDEX (\w+)/.exec(d)?.[1];
      assert.ok(d.startsWith('SEARCH') && index, `${d}, in ${sql}`);
      assert.equal(firstColumn(index), 'hunt_id', `${d}: led by hunt_id`);
    }
  }
});

// Every way out of a page drawn for a hunt opens the same hunt; an address names the hunt its page is; and the
// order a home's hunt is chosen in, pinned harder.

test('in the reader\'s order: the shown hunt when it has the home, else the first that answered or noted it, else the first whose search has it', async () => {
  const { env, raw } = await world(threeHunts);
  // Lisa's shown, with no search and nothing of p_1: the owner's and Mom & Dad's searches both have it; the owner's is first.
  assert.equal(mainOf(await html(env, OWNER, '/p/p_1', { hunt: LISAS })), OWNER_HUNT);
  // p_5: Lisa answered it in Lisa's, and Mom noted it in Mom & Dad's, earlier in the owner's order.
  add(raw, 'reactions', { property_id: 'p_5', at: T0 + 2, thumb: 1, hunt_id: LISAS, person_id: LISA });
  add(raw, 'notes', { property_id: 'p_5', at: T0 + 2, body: 'Ask about the roof.', hunt_id: MOMS, person_id: MOM });
  assert.equal(mainOf(await html(env, OWNER, '/p/p_5', { hunt: LISAS })), LISAS, 'the shown hunt, which answered it');
  assert.equal(mainOf(await html(env, OWNER, '/p/p_5')), MOMS, 'the first, in their order, where it was answered or noted');
});

test('the search in force is the newest', async () => {
  // world() gave Mom & Dad's search € 450.000 at most, which p_4 (€ 480.000) is above.
  const { env, raw } = await world();
  add(raw, 'scopes', { at: T0 + 1, author: 'him', json: JSON.stringify({ ...SEARCH, price_max: 500_000 }), hunt_id: MOMS, person_id: MOM });
  assert.equal(mainOf(await html(env, OWNER, '/p/p_4', { hunt: MOMS })), MOMS, 'the newer search has it');
  add(raw, 'scopes', { at: T0 + 2, author: 'him', json: JSON.stringify(SEARCH), hunt_id: MOMS, person_id: MOM });
  assert.equal(mainOf(await html(env, OWNER, '/p/p_4', { hunt: MOMS })), OWNER_HUNT, 'and the newest has it not');
});

test('a bare place map, and the homes round it, follow the hunt that has the home, not the cookie', async () => {
  const { env, raw } = await world();
  raw.prepare(`UPDATE properties SET lat = ? + (CAST(substr(id, 3) AS INTEGER) * 0.001), lon = ? WHERE id IN ('p_1', 'p_2', 'p_3', 'p_4', 'p_5', 'p_6')`).run(MECHELEN.lat, MECHELEN.lon);
  await seedPlaces(env, MOMS, THEIR_STATIONS);
  // p_4, the cookie on Mom & Dad's, whose search hasn't it: the owner's panel, stations and homes.
  assert.ok(!toAarschot(await html(env, OWNER, '/p/p_4/map', { hunt: MOMS })), 'the owner\'s stations');
  const res = await browse(env, '/p/p_4/others', { headers: await headers(env, OWNER, MOMS) });
  const cards = ((await res.json()) as { cards: Record<string, string> }).cards;
  assert.ok(Object.keys(cards).length > 0 && Object.values(cards).every((c) => c.includes(`c=${OWNER_HUNT}`)), `the owner's homes round it: ${Object.keys(cards).join(' ')}`);
  // p_5, the owner's hunt shown: outside its area, inside Mom & Dad's. Their stations.
  assert.ok(toAarschot(await html(env, OWNER, '/p/p_5/map', { hunt: OWNER_HUNT })), 'Mom & Dad\'s stations');
  const live = await html(env, OWNER, '/p/p_5', { hunt: OWNER_HUNT, live: true });
  const named = [...live.matchAll(/name="hunt" value="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(named.length >= 3 && named.every((h) => h === MOMS), `its redraw, Mom & Dad's: ${named.join(' ')}`);
});

test('Mom & Dad\'s lists, and a map\'s way back, keep their hunt', async () => {
  const { env } = await world();
  const all = await html(env, OWNER, '/all?c=h_mom0000000', { hunt: OWNER_HUNT });
  const rows = [...all.matchAll(/<a href="(\/all\?p=[^"]+)"/g)].map((m) => m[1]!);
  assert.ok(rows.length >= 3 && rows.every((h) => h.endsWith('&amp;c=h_mom0000000')), rows.join(' '));
  const today = await html(env, OWNER, '/?c=h_mom0000000', { hunt: OWNER_HUNT });
  const todays = [...today.matchAll(/<a href="(\/\?p=[^"]+)"/g)].map((m) => m[1]!);
  assert.ok(todays.length >= 1 && todays.every((h) => h.endsWith('&amp;c=h_mom0000000')), todays.join(' '));
  const map = await browse(env, '/all/map?tier=opportunity&c=h_mom0000000', { headers: await headers(env, OWNER) });
  const kept = map.headers.getSetCookie().find((c) => c.startsWith('house_all='));
  assert.ok(kept && !/c%3D|c=h_/.test(kept.split(';')[0]!), `the map's filters remembered: ${kept}`);
  const back = await browse(env, `/all/map?last=1&c=${OWNER_HUNT}`, { redirect: 'manual', headers: await headers(env, OWNER) });
  assert.match(back.headers.get('location') ?? '', new RegExp(String.raw`[?&]c=${OWNER_HUNT}`), `${back.headers.get('location')}`);
});

test('the Map\'s card opens the home, its map and its address in the map\'s hunt', async () => {
  const { env, raw } = await world();
  raw.prepare(`UPDATE properties SET lat = ? + (CAST(substr(id, 3) AS INTEGER) * 0.001), lon = ? WHERE id IN ('p_1', 'p_2', 'p_3', 'p_4')`).run(MECHELEN.lat, MECHELEN.lon);
  const key = addressKey('2800', ...addressParts('Flatstraat', '12', '1'))!;
  raw.prepare(`UPDATE properties SET street = 'Flatstraat', number = '12', box = '1', address_key = ? WHERE id = 'p_1'`).run(key);
  const building = addressPath(buildingOf(key))!;
  for (const path of ['/all/map/home/p_1?n=2&c=h_mom0000000', '/all/map?tap=p_1&c=h_mom0000000']) {
    const card = await html(env, OWNER, path, { hunt: OWNER_HUNT });
    const links = [...card.matchAll(/href="(\/p\/p_1[^"]*)"/g)].map((m) => m[1]!);
    assert.ok(links.length >= 3 && links.every((h) => h.includes('c=h_mom0000000')), `${path}: ${links.join(' ')}`);
    assert.ok(links.includes('/p/p_1/map?c=h_mom0000000'), `${path}: Its map`);
  }
  assert.ok((await html(env, OWNER, '/all/map/home/p_1?n=2&c=h_mom0000000', { hunt: OWNER_HUNT })).includes(`href="${building}?from=all&amp;c=h_mom0000000"`), 'its address');
});

test('Side by side, and each way out of it, follow its hunt', async () => {
  const { env, raw } = await world();
  const page = await html(env, OWNER, '/compare?a=p_1&b=p_2&c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.equal(mainOf(page), MOMS);
  const homes = [...page.matchAll(/href="(\/p\/[^"]*)"/g)].map((m) => m[1]!);
  assert.ok(homes.length >= 3 && homes.every((h) => /^\/p\/p_[12]\?c=h_mom0000000(?:#compare-p_1)?$/.test(h)), homes.join(' '));
  assert.ok(homes.includes('/p/p_1?c=h_mom0000000#compare-p_1'), 'its way back');
  // A home merged since: the page under the id it lives under now, in the same hunt.
  add(raw, 'properties', { id: 'p_7', postcode: '2800', price: 400_000, status: 'for_sale', first_seen: T0, last_seen: T0, merged_into: 'p_1' });
  const to = async (path: string) => (await browse(env, path, { redirect: 'manual', headers: await headers(env, OWNER, OWNER_HUNT) })).headers.get('location');
  assert.equal(await to('/compare?a=p_7&b=p_2&c=h_mom0000000'), '/compare?a=p_1&b=p_2&c=h_mom0000000');
  assert.equal(await to('/compare?a=p_7&b=p_1&c=h_mom0000000'), '/p/p_1?c=h_mom0000000');
  // Asked without two homes: its way to the shortlist is to Mom & Dad's.
  const none = await browse(env, '/compare?c=h_mom0000000', { headers: await headers(env, OWNER, OWNER_HUNT) });
  assert.equal(none.status, 400);
  assert.match(await none.text(), /href="\/all\?mine=watching&amp;mine=visiting&amp;mine=offer&amp;c=h_mom0000000"/);
});

test('a row of several homes opens their address in the list\'s hunt, and the address keeps it', async () => {
  const { env, raw } = await world();
  const key = (box: string) => addressKey('2800', ...addressParts('Flatstraat', '12', box))!;
  for (const [id, box] of [['p_1', '1'], ['p_2', '2']] as const) {
    raw.prepare(`UPDATE properties SET street = 'Flatstraat', number = '12', box = ?, address_key = ? WHERE id = ?`).run(box, key(box), id);
  }
  const path = addressPath(buildingOf(key('1')))!;
  const all = await html(env, OWNER, '/all?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.ok(all.includes(`href="${path}?from=all&amp;c=h_mom0000000"`), 'the row of the two, in Mom & Dad\'s All homes');
  const page = await html(env, OWNER, `${path}?from=all&c=h_mom0000000`, { hunt: OWNER_HUNT });
  assert.equal(mainOf(page), MOMS, 'the address, drawn for Mom & Dad\'s');
  const homes = [...page.matchAll(/<li><a href="(\/p\/[^"]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(homes.sort(), ['/p/p_1?c=h_mom0000000', '/p/p_2?c=h_mom0000000'], 'each home opens in it');
  assert.match(page, /<a class="back" href="\/all\?last=1&amp;c=h_mom0000000#r-/, 'and its way back');
  // Someone in one hunt: addresses that name none.
  const mom = await html(env, MOM, `${path}?from=all`);
  assert.ok([...mom.matchAll(/<li><a href="(\/p\/[^"]+)"/g)].every((m) => !m[1]!.includes('c=')));
});

test('Today\'s and the judges\' ways out follow the hunt they are drawn for', async () => {
  const { env } = await world();
  const at = Date.now() - 60_000;
  await setUserStatus(env, { person: MOM, hunt: MOMS }, 'p_2', 'watching', at);
  await setUserStatus(env, { person: MOM, hunt: MOMS }, 'p_2', null, at + 1);
  const today = await html(env, OWNER, '/?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.match(today, /<a href="\/p\/p_2\?c=h_mom0000000">Taken off by Mom: /);
  assert.match(today, /<a class="jstrip" href="\/judges\?c=h_mom0000000"/);
  const judges = await html(env, OWNER, '/judges?c=h_mom0000000', { hunt: OWNER_HUNT });
  assert.match(judges, /<a class="jmore" href="\/all\?tier=opportunity&amp;mine=none&amp;c=h_mom0000000">/);
  // Someone in one hunt: links that name none.
  assert.match(await html(env, MOM, '/'), /<a class="jstrip" href="\/judges"/);
});

test('Same home?\'s answers on Mom & Dad\'s panel come back to it, with script and without', async () => {
  const { env, raw } = await world();
  for (const id of ['p_1', 'p_2', 'p_3']) {
    add(raw, 'listings', { key: `site-a:${id}`, property_id: id, source: 'site-a', source_id: id, url: `https://www.site-a.test/${id}`, data: '{}', hash: 'h', row_hash: 'r',
      price: 400_000, first_seen: T0, last_seen: T0 });
  }
  const pair = (b: string) => Number((raw.prepare(`INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b) VALUES ('p_1', ?, 'same address', ?, '["site-a:p_1"]', ?) RETURNING id`)
    .get(b, T0, JSON.stringify([`site-a:${b}`])) as { id: number }).id);
  const [one, two] = [pair('p_2'), pair('p_3')];
  const answer = async (id: number, live: boolean) => browse(env, `/same/${id}`, { method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ answer: 'different', from: 'home', home: 'p_1', pair: String(id), hunt: MOMS, back: '/p/p_1?c=h_mom0000000' }),
    headers: await headers(env, OWNER, OWNER_HUNT, live) });
  const reply = await answer(one, true);
  assert.equal(reply.status, 200);
  const named = [...(await reply.text()).matchAll(/name="hunt" value="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(named.length >= 3 && named.every((h) => h === MOMS), `the panel it redraws is Mom & Dad's: ${named.join(' ')}`);
  // Without script: back to the home's page, on Mom & Dad's panel.
  const back = async (res: Response) => {
    assert.equal(res.status, 303);
    return new URL(res.headers.get('location')!, 'https://x.invalid');
  };
  const plain = await back(await answer(two, false));
  assert.equal(plain.pathname, '/p/p_1');
  assert.equal(plain.searchParams.get('c'), MOMS, `${plain}`);
  const apart = await back(await browse(env, '/p/p_1/separate', { method: 'POST', redirect: 'manual',
    body: new URLSearchParams({ listing: 'site-a:p_1', home: 'p_1', hunt: MOMS, shown: '' }), headers: await headers(env, OWNER, OWNER_HUNT) }));
  assert.equal(apart.pathname, '/p/p_1');
  assert.equal(apart.searchParams.get('c'), MOMS, `${apart}`);
});

test('the opened place map writes the hunt its page is drawn for, never the one its address named', () => {
  assert.match(PLACE_SCRIPT, /document\.querySelector\('main\[data-several\]'\)/, 'the page\'s hunt, as main says it');
  assert.doesNotMatch(PLACE_SCRIPT, /URLSearchParams\(location\.search\)\.get\('c'\)/, 'not the address\'s');
});
