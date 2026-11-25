// One row per address. The homes at one street and number fold into one row of
// Today and All homes, by the site's own key of an address cut before its box (lib/fold.ts), never
// by a guess; the filters and sorts apply to the homes inside it. The row opens the address
// (pages/address.ts): its homes told apart as flats by price and energy label, and one answer for
// a whole flat, which is his answer to each of its pairs as Same home? takes it, one click a pair.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { ANYWHERE, browse, INPUT, OWNER_STATIONS, post, session, setStep, testDb } from '../lib/testdb.ts';
import { addressKey, addressParts } from '../lib/address.ts';
import { addressPath, buildingOf, buildingOfPath, flatsOf, foldAnchor } from '../lib/fold.ts';
import { listHomes, type ListQuery } from '../store.ts';
import { OWNER_HUNT } from '../people.ts';
import { MOST_COLUMNS } from '../lib/screens.ts';
import { MOST_PAIRS } from './address.ts';

const NOW = Date.now();
const DAY = 86_400_000;
type Env = Parameters<typeof browse>[0];
const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string) => (await as(env, path)).text();
const ALL = { hunt: OWNER_HUNT, stations: OWNER_STATIONS, ...ANYWHERE, tier: [], type: [], postcode: [], minPrice: null, maxPrice: null, beds: null, area: null, epc: [], parking: '',
  status: [], mine: [], source: [], sort: 'newest', page: 1 } as unknown as ListQuery;
const FICTION = '/address/2801/chaussee-de-fiction/26';
const ANCHOR = 'r-a2801_chaussee-de-fiction_26';

interface Home { postcode?: string; street?: string | null; number?: string | null; box?: string | null; price?: number | null; epc?: string | null;
  type?: string; seen?: number; ads?: number; tier?: string; status?: string; mine?: string | null; slot?: number }
function home(db: DatabaseSync, id: string, o: Home = {}) {
  const seen = o.seen ?? NOW - 10 * DAY;
  const [postcode, street, number, box] = [o.postcode ?? '2801', o.street === undefined ? 'Chaussée de Fiction' : o.street, o.number === undefined ? '26' : o.number, o.box ?? null];
  const key = addressKey(postcode, ...addressParts(street, number, box));
  db.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  db.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  db.prepare(`INSERT INTO properties (id, postcode, street, number, box, type, bedrooms, living_m2, price, status, first_seen, last_seen, address_key, address_slot)
              VALUES (?, ?, ?, ?, ?, ?, 2, 80, ?, ?, ?, ?, ?, ?)`)
    .run(id, postcode, street, number, box, o.type ?? 'apartment', o.price === undefined ? 250000 : o.price, o.status ?? 'for_sale', seen, seen, key, o.slot ?? 0);
  if (o.mine) setStep(db, id, o.mine);
  for (let i = 0; i < (o.ads ?? 1); i++) {
    const data = JSON.stringify({ photos: [`https://x/${id}-${i}.jpg`], ...(o.epc ? { epc_label: o.epc } : {}), agency: 'Agence Test' });
    db.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
                VALUES (?, ?, ?, ?, ?, ?, 'h', 'r', ?, ?, ?)`).run(`${i ? 'site-e' : 'site-a'}:${id}`, id, i ? 'site-e' : 'site-a', id, `https://x/${id}/${i}`, data, o.price === undefined ? 250000 : o.price, seen, seen);
  }
  db.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
              VALUES (?, ?, 'r_0', ?, 'final', ?, 70, 'why', ?, 'jv', 't')`).run(`${id}:r_0:final`, id, seen, o.tier ?? 'maybe', INPUT.hash);
}
/** A pair the rules raised between two homes, about their ads as they are. */
function pair(db: DatabaseSync, x: string, y: string): number {
  const [a, b] = x < y ? [x, y] : [y, x];
  const ads = (id: string) => JSON.stringify((db.prepare(`SELECT key FROM listings WHERE property_id = ? ORDER BY key`).all(id) as Array<{ key: string }>).map((r) => r.key));
  return Number((db.prepare(`INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b) VALUES (?, ?, 'same address', 1000, ?, ?) RETURNING id`)
    .get(a, b, ads(a), ads(b)) as { id: number }).id);
}
/** Chaussée de Fiction 26 in Heffen: two flats of two homes each, a flat alone, and a pair
 *  the rules raised between two flats (their prices differ: not one flat). The same street and
 *  number in Berchem: another address. */
function fiction(db: DatabaseSync) {
  home(db, 'p_a1', { box: '1', price: 250000, epc: 'C' });
  home(db, 'p_a2', { box: '2', price: 250000, epc: 'C', ads: 2 });
  home(db, 'p_b1', { box: '3', price: 300000, epc: 'B' });
  home(db, 'p_b2', { box: '4', price: 300000, epc: 'B' });
  home(db, 'p_c1', { box: '5', price: 350000, epc: 'B', tier: 'opportunity' });
  home(db, 'p_u', { postcode: '2600', box: '1', price: 275000 });
  home(db, 'p_s', { postcode: '1000', street: 'Rue de la Loi', number: '16', price: 200000 });
  home(db, 'p_n', { street: null, number: null, price: 260000 });
  return { a: pair(db, 'p_a1', 'p_a2'), b: pair(db, 'p_b1', 'p_b2'), cross: pair(db, 'p_a1', 'p_b1') };
}
const rowsOf = (page: string) => [...page.split('<ol class="rows"')[1]!.split('</ol>')[0]!.matchAll(/<li class="row[^"]*"><a href="([^"]+)" id="([^"]+)"/g)].map((m) => [m[1]!, m[2]!]);

// ---------------------------------------------------------------- the key

test('a building is its key cut before the box, by the same rules as the run’s keys; its page and its anchor read back the same', () => {
  const shared = JSON.parse(readFileSync(new URL('../../../schema/address-cases.json', import.meta.url), 'utf8')) as { cases: Array<{ key: string | null; postcode: string | null; parts: [string | null, string | null, string | null] }> };
  for (const c of shared.cases.filter((x) => x.key)) {
    const building = buildingOf(c.key!);
    assert.equal(building, addressKey(c.postcode, c.parts[0], c.parts[1], null), `${c.key}: the box cut, nothing else`);
    const path = addressPath(building)!;
    assert.ok(path, `${c.key}: a page`);
    const [, , code, street, number] = path.split('/');
    assert.equal(buildingOfPath(code!, street!, number!), building, `${path}: read back`);
    assert.match(foldAnchor(building), /^r-a[0-9a-z_-]+$/);
  }
  assert.equal(buildingOfPath('2801', 'chaussee de fiction', '26'), null, 'a space is not in a path');
  assert.equal(buildingOfPath('106', 'x', '1'), null);
});

test('flats: one price and one label, and a pair the rules raised that he has not called two homes', () => {
  const h = (id: string, price: number | null, epc: string | null) => ({ id, price, epc });
  const homes = [h('a', 1, 'C'), h('b', 1, 'C'), h('c', 1, 'C'), h('d', 2, 'C'), h('e', 1, null)];
  assert.deepEqual(flatsOf(homes, [['a', 'b'], ['a', 'd'], ['b', 'e']]).map((f) => f.map((x) => x.id)), [['a', 'b'], ['c'], ['d'], ['e']],
    'c has no pair with them: never one flat by a guess; d and e differ in price or label');
  assert.deepEqual(flatsOf(homes, []).length, 5);
});

// ---------------------------------------------------------------- the rows

test('homes at one street and number are one row, opening their address; a home alone, or without an address, is an ordinary row', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  const page = await html(env, '/all');
  const rows = rowsOf(page);
  assert.equal(rows.length, 4, 'Heffen, Berchem, Rue de la Loi, and the home without an address');
  assert.deepEqual(rows.find(([href]) => href.startsWith('/address/')), [`${FICTION}?from=all`, ANCHOR]);
  const fold = new RegExp(`<li class="row fold"><a href="${FICTION.replace(/\//g, '\\/')}\\?from=all" id="${ANCHOR}" data-page>[\\s\\S]*?</li>`).exec(page)![0];
  assert.match(fold, /<span class="adsn" aria-hidden="true">6<\/span>/, 'how many ads, on its photo');
  assert.match(fold, /<span class="fw">3 flats, 6 ads<\/span>/);
  assert.ok(rows.some(([href]) => href === '/all?p=p_u'), 'the same street and number in another postcode: another address');
  assert.ok(rows.some(([href]) => href === '/all?p=p_n'));
  assert.match(page, /<div class="count"><span>8 homes at 4 addresses/, 'the count says homes and rows');
  const { cards, rows: total, homes } = await listHomes(env, ALL);
  assert.deepEqual([cards.length, total, homes], [4, 4, 8]);
  assert.deepEqual(cards.find((c) => c.fold)!.fold!.ids.sort(), ['p_a1', 'p_a2', 'p_b1', 'p_b2', 'p_c1']);
});

test('filters and sorts apply to the homes inside: a row shows when any of its homes matches, where its best would be', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  const cheap = await listHomes(env, { ...ALL, maxPrice: 260000 });
  const fold = cheap.cards.find((c) => c.fold);
  assert.deepEqual(fold?.fold?.ids.sort(), ['p_a1', 'p_a2'], 'only its homes that match');
  assert.equal(cheap.homes, 4, 'Rue de la Loi, the two of Heffen, the home without an address');
  const one = await listHomes(env, { ...ALL, minPrice: 340000 });
  assert.deepEqual(one.cards.map((c) => [c.id, c.fold]), [['p_c1', null]], 'one home matches: an ordinary row');
  const priced = await listHomes(env, { ...ALL, sort: 'price_asc' });
  assert.deepEqual(priced.cards.map((c) => c.fold ? 'Fiction' : c.id), ['p_s', 'Fiction', 'p_n', 'p_u'], 'by its cheapest home: 250.000');
  assert.equal(priced.cards[1]!.id, 'p_a1', 'the row shows its best home by the sort');
  const dear = await listHomes(env, { ...ALL, sort: 'price_desc' });
  assert.deepEqual(dear.cards.map((c) => c.fold ? 'Fiction' : c.id), ['Fiction', 'p_u', 'p_n', 'p_s'], 'by its dearest: 350.000');
  assert.equal(dear.cards[0]!.id, 'p_c1');
  const page = await html(env, '/all?max_price=260000');
  assert.match(page, /4 homes at 3 addresses/);
  assert.match(page, /<span class="fw">2 ads<\/span>|<span class="fw">3 ads<\/span>/, 'one flat by price and label: its ads');
});

test('the pages count rows: a hundred rows a page, the homes of a row on its page', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  for (let i = 0; i < 99; i++) home(raw, `p_x${String(i).padStart(3, '0')}`, { postcode: '2800', street: 'Teststraat', number: String(i + 1), seen: NOW - 20 * DAY - i });
  const first = await listHomes(env, ALL);
  assert.equal(first.cards.length, 100);
  assert.equal(first.rows, 103);
  assert.equal(first.homes, 107);
  const second = await listHomes(env, { ...ALL, page: 2 });
  assert.equal(second.cards.length, 3);
  const ids = [...first.cards, ...second.cards].flatMap((c) => c.fold?.ids ?? [c.id]);
  assert.equal(new Set(ids).size, 107, 'each home on one page, once');
  const page = await html(env, '/all');
  assert.match(page, /<nav class="more" aria-label="Pages"><a href="[^"]*page=2[^"]*">Next 3<\/a><\/nav>/, 'the rest: three rows');
});

test('Today folds too: a row of several homes is in Unread, whole, when any of them has news; it is unread while any of them is, and opens its address', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 5 * 3_600_000));
  raw.prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', 'p_b2', ?, ?, 'Opportunity', 'pushed', 'https://house.test/p/p_b2?via=push')`)
    .run(NOW - 3_600_000, NOW - 3_600_000);
  const page = await html(env, '/');
  const unread = page.split('<div class="sect" id="unread-head" data-part>')[1]!.split('</ol>')[0]!;
  assert.match(unread, /^<h2>Unread<span class="cnt">1<\/span><\/h2>/, 'one home unread: the count is of homes');
  const row = new RegExp(`<li class="row fold[^"]*"><a href="${FICTION.replace(/\//g, '\\/')}\\?from=home" id="${ANCHOR}" data-page>[\\s\\S]*?</li>`).exec(unread)?.[0];
  assert.ok(row, 'p_b2 has news: the row of its address is in Unread');
  assert.equal(page.split(`id="${ANCHOR}"`).length, 2, 'and nowhere else on Today');
  assert.match(row, /<span class="facts"><b class="ureason u-opp" id="ur-p_b2" data-part data-home="p_b2">New opportunity<\/b>(<b class="ureason" id="ur-p_[a-z0-9]+" data-part data-home="p_[a-z0-9]+"><\/b>){4}<span/,
    'the facts start with the reason of the home with news, each of its homes with its part');
  const dots = [...row.matchAll(/<span class="rm" id="rm-(p_[a-z0-9]+)" data-part data-home="p_[a-z0-9]+">(<i class="udot"[^>]*><\/i>)?<\/span>/g)];
  assert.deepEqual(dots.map((d) => d[1]).sort(), ['p_a1', 'p_a2', 'p_b1', 'p_b2', 'p_c1'], 'each home its dot’s part, after the link');
  assert.deepEqual(dots.filter((d) => d[2]).map((d) => d[1]), ['p_b2'], 'the row is unread by its one unread home');
  assert.match(row, /<\/a>(<span class="rm"[^>]*>(<i[^>]*><\/i>)?<\/span>){5}<\/li>$/);
});

const H = 3_600_000;
const pushedAt = (raw: DatabaseSync, id: string, at: number) => raw.prepare(
  `INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'pushed', ?)`).run(id, at, at, `https://house.test/p/${id}?via=push`);
const opensOf = (raw: DatabaseSync) => (raw.prepare(`SELECT property_id, screen FROM opens ORDER BY id`).all() as Array<{ property_id: string; screen: string }>)
  .map((o) => `${o.property_id} ${o.screen}`);
/** The part of Today under Unread's heading: its heading, and its list. */
const unreadOn = (page: string) => page.split('<div class="sect" id="unread-head" data-part>')[1]!.split('</ol>')[0]!;

test('opening an address is his open of each home there, as opening a home is: from Today, on Today, where its row keeps its place in Unread, without its dot', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 5 * H));
  pushedAt(raw, 'p_b2', NOW - 2 * H);
  pushedAt(raw, 'p_a1', NOW - H);
  await as(env, `${FICTION}?from=home`, { method: 'HEAD' });
  assert.deepEqual(opensOf(raw), [], 'a HEAD is no open');
  let today = await html(env, '/');
  assert.match(unreadOn(today), /^<h2>Unread<span class="cnt">2<\/span><\/h2>/);
  assert.match(unreadOn(today), /<span class="facts"><b class="ureason u-opp" id="ur-p_a1" data-part data-home="p_a1">New opportunity<\/b><b class="ureason u-opp" id="ur-p_b2"/,
    'the newest news first');
  const page = await html(env, `${FICTION}?from=home`);
  assert.deepEqual(opensOf(raw).sort(), ['p_a1 today', 'p_a2 today', 'p_b1 today', 'p_b2 today', 'p_c1 today'], 'each home it shows, opened on Today');
  assert.match(page, /<b class="tbadge" id="tab-unread" data-part><\/b>/, 'the tab’s count, after his opens: none left');
  today = await html(env, '/');
  const unread = unreadOn(today);
  assert.match(unread, /^<h2>Unread<\/h2><\/div>/, 'nothing unread: no count, no Mark all read');
  const row = new RegExp(`<li class="row fold[^"]*"><a href="[^"]+" id="${ANCHOR}"[\\s\\S]*?</li>`).exec(unread)?.[0];
  assert.ok(row, 'read on Today: the row keeps its place in Unread, where the way back lands');
  assert.ok(!row.includes('udot'), 'without its dot');
  assert.match(unread, /<ol class="rows" data-read="unread">/, 'its reason greyed');
  // From All homes, on All homes; else, its own page.
  for (const path of [`${FICTION}?from=all`, FICTION, `${FICTION}?from=constructor`]) await html(env, path);
  assert.deepEqual(opensOf(raw).slice(5).map((o) => o.split(' ')[1]), [...Array(5).fill('all'), ...Array(10).fill('page')]);
});

test('Unread draws a home with news that neither of Today’s lists shows as they would, with any other such home at its address, but apart from a row a list makes of it', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  // Two flats of Rue Haute 5 that Today does not list (the judge said no; one is under option), both his news.
  home(raw, 'p_h1', { postcode: '1000', street: 'Rue Haute', number: '5', box: '1', tier: 'no', price: 300000 });
  home(raw, 'p_h2', { postcode: '1000', street: 'Rue Haute', number: '5', box: '2', tier: 'no', status: 'under_option' });
  // And a flat of Chaussée de Fiction 26 that is not for sale: Today lists the others there as one row.
  home(raw, 'p_w', { box: '9', status: 'under_option', price: 260000 });
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 5 * H));
  for (const id of ['p_h1', 'p_h2', 'p_w']) raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, ?, 'page')`).run(NOW - 4 * H, id);
  const event = (id: string, at: number, kind: string, old: string, nu: string) =>
    raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES (?, '', ?, ?, ?, ?, ?)`).run(id, at, kind, old, nu, at);
  event('p_h1', NOW - 3 * H, 'price', '310000', '300000');
  event('p_h2', NOW - 2 * H, 'status', 'for_sale', 'under_option');
  event('p_w', NOW - H, 'status', 'for_sale', 'under_option');
  raw.exec(`UPDATE verdicts SET raw = '{"standout":"Garden at the back"}' WHERE property_id = 'p_h2'`);
  const unread = unreadOn(await html(env, '/'));
  assert.match(unread, /^<h2>Unread<span class="cnt">3<\/span><\/h2>/);
  const rows = [...unread.matchAll(/<li class="row[^"]*"><a href="([^"]+)" id="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [['/?p=p_w', 'r-p_w'], ['/address/1000/rue-haute/5?from=home', 'r-a1000_rue-haute_5']],
    'the newest news first; p_w a row of its own, its address being a row of Today’s list already');
  const haute = /<li class="row fold[\s\S]*?<\/li>/.exec(unread)![0];
  assert.match(haute, /<span class="facts"><b class="ureason u-opt" id="ur-p_h2" data-part data-home="p_h2">Under option<\/b><b class="ureason u-price" id="ur-p_h1" data-part data-home="p_h1">Price down € 10\.000<\/b><span class="state under_option dup">/,
    'drawn as a list draws it: each home’s reason, the newest first, and its status said once');
  assert.match(haute, /<span class="tw no">No<\/span>/);
  assert.match(haute, /<span class="stand">Garden at the back<\/span>/);
  assert.match(haute, /<span class="fw">2 flats<\/span>/);
  assert.equal((haute.match(/<i class="udot"/g) ?? []).length, 2, 'both unread');
  assert.equal((await html(env, '/')).split(`id="${ANCHOR}"`).length, 2, 'Chaussée de Fiction 26: one row of its own still');
});

test('All homes: a row of several homes has each home’s dot and reason, the unread first and the newest news first', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 5 * H));
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, 'p_b1', 'page')`).run(NOW - 4 * H);
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES ('p_b1', '', ?, 'price', '310000', '300000', ?)`).run(NOW - 3 * H, NOW - 3 * H);
  pushedAt(raw, 'p_c1', NOW - 2 * H);
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, 'p_c1', 'page')`).run(NOW - 10 * 60_000);   // read a moment ago: its news still said
  const page = await html(env, '/all');
  const row = new RegExp(`<li class="row fold[^"]*"><a href="${FICTION.replace(/\//g, '\\/')}\\?from=all" id="${ANCHOR}"[\\s\\S]*?</li>`).exec(page)![0];
  assert.match(row, /<span class="facts"><b class="ureason u-price" id="ur-p_b1" data-part data-home="p_b1">Price down € 10\.000<\/b><b class="ureason u-opp" id="ur-p_c1" data-part data-home="p_c1">New opportunity<\/b>/,
    'p_b1 unread, then p_c1, read: its news is newer, but the row is unread for p_b1’s');
  const dots = [...row.matchAll(/<span class="rm" id="rm-(p_\w+)" data-part data-home="p_\w+">(<i class="udot"[^>]*><\/i>)?<\/span>/g)];
  assert.deepEqual(dots.map((d) => [d[1], Boolean(d[2])]).slice(0, 2), [['p_b1', true], ['p_c1', false]]);
  assert.match(page, /<b class="tbadge" id="tab-unread" data-part><span class="vh">, <\/span>1<span class="vh"> unread<\/span><\/b>/);
});

// ---------------------------------------------------------------- the address

test('the address: its homes as flats by price and label, each with its portals and verdicts, and a way back that names the list', async () => {
  const { env, raw } = testDb({ anywhere: true });
  fiction(raw);
  const page = await html(env, `${FICTION}?from=all`);
  assert.match(page, new RegExp(`<a class="back" href="/all\\?last=1#${ANCHOR}">[\\s\\S]*?All homes</a>`), 'back to the row it was opened on');
  assert.match(page, /<h1>Chaussée de Fiction 26<\/h1><span class="big">from € 250\.000<\/span>/);
  assert.match(page, /<p class="asub">2801 Heffen, 6 ads from Agence Test<\/p>/);
  assert.match(page, /<h2>3 flats, by price and energy label<\/h2>/);
  const flats = page.split('<section class="flat"').slice(1);
  assert.equal(flats.length, 3);
  assert.match(flats[0]!, /<b>€ 250\.000<\/b>/);
  assert.match(flats[0]!, /<li><a href="\/p\/p_a2"><span class="src">Site A, Site E<\/span><span class="tw maybe">Maybe<\/span>/, 'each home: its portals and its verdict');
  assert.match(flats[0]!, /<button class="btn" name="answer" value="same">One flat, three ads<\/button><button class="btn line" name="answer" value="different">Not the same<\/button>/);
  assert.match(flats[1]!, /One flat, two ads/);
  assert.ok(!flats[2]!.includes('<form'), 'a flat of one home: nothing to answer');
  assert.match(flats[2]!, /<span class="tw opportunity">Opportunity<\/span>/);
  assert.match(page, /<p class="quiet1">1 question here waits in <a href="\/same\/at\/2801\/chaussee-de-fiction\/26">Same home\?<\/a><\/p>/,
    'the pair between two flats waits in the address’s screen of Same home?, one question, which the line opens');
  assert.match(await html(env, `${FICTION}?from=home`), new RegExp(`<a class="back" href="/#${ANCHOR}">[\\s\\S]*?Today</a>`));
  for (const path of ['/address/2801/chaussee-de-fiction/27', '/address/2801/Chaussee/26', '/address/106/x/1'])
    assert.equal((await as(env, path)).status, 404, path);
});

/** `n` homes at Chaussée de Fiction 26, each a flat of its own (each its price), and a pair the
 *  rules raised between each and the next: n - 1 pairs, every one between two flats. */
function chain(db: DatabaseSync, n: number): number[] {
  for (let i = 0; i < n; i++) home(db, `p_k${String(i).padStart(2, '0')}`, { box: String(i + 1), price: 200000 + i * 1000, epc: 'C' });
  return Array.from({ length: n - 1 }, (_, i) => pair(db, `p_k${String(i).padStart(2, '0')}`, `p_k${String(i + 1).padStart(2, '0')}`));
}
const railOf = (page: string) => page.match(/<small class="sug" id="rail-same" data-part>(\d*)<\/small>/)?.[1];

test('what waits at the address is counted as Same home? asks it, as the rail counts it: the address’s screen once, which the line opens; past its most homes, each pair is a question of its own', async () => {
  // As many homes as one screen shows side by side: every pair between them is the one screen.
  const full = testDb({ anywhere: true });
  chain(full.raw, MOST_COLUMNS);
  const one = await html(full.env, FICTION);
  assert.match(one, /<p class="quiet1">1 question here waits in <a href="\/same\/at\/2801\/chaussee-de-fiction\/26">Same home\?<\/a><\/p>/, `${MOST_COLUMNS - 1} pairs, one screen`);
  assert.equal(railOf(one), '1', 'the rail says the same');

  // Only the flats' own pairs wait: each flat's answer here asks them, and the line says nothing.
  const flats = testDb({ anywhere: true });
  home(flats.raw, 'p_a1', { box: '1', price: 250000, epc: 'C' });
  home(flats.raw, 'p_a2', { box: '2', price: 250000, epc: 'C' });
  home(flats.raw, 'p_b1', { box: '3', price: 300000, epc: 'B' });
  home(flats.raw, 'p_b2', { box: '4', price: 300000, epc: 'B' });
  pair(flats.raw, 'p_a1', 'p_a2');
  pair(flats.raw, 'p_b1', 'p_b2');
  const own = await html(flats.env, FICTION);
  assert.equal((own.match(/value="same">One flat, two ads</g) ?? []).length, 2, 'each flat asks its own pair');
  assert.ok(!own.includes('class="quiet1"'), 'no line for what the flats ask');
  assert.equal(railOf(own), '1', 'though Same home? holds them as the address’s screen');

  // One home more: the address has no screen, and each pair is its own, the first one opened. A
  // pair at another address is the rail's, not this line's.
  const over = testDb({ anywhere: true });
  const ids = chain(over.raw, MOST_COLUMNS + 1);
  home(over.raw, 'p_s1', { postcode: '1000', street: 'Rue de la Loi', number: '16', box: '1' });
  home(over.raw, 'p_s2', { postcode: '1000', street: 'Rue de la Loi', number: '16', box: '2', price: 260000 });
  pair(over.raw, 'p_s1', 'p_s2');
  const each = await html(over.env, FICTION);
  assert.match(each, new RegExp(`<p class="quiet1">${MOST_COLUMNS} questions here wait in <a href="/same/${ids[0]}">Same home\\?</a></p>`), 'a question a pair, the oldest first');
  assert.equal(railOf(each), String(MOST_COLUMNS + 1), 'the rail counts every question, this address’s and the other’s');
});

/** The form of the nth flat on the page, as his page would send it, with this answer. */
function formOf(page: string, n: number, answer: 'same' | 'different', tap: string): URLSearchParams {
  const form = page.split('<form class="one"')[n + 1]!.split('</form>')[0]!;
  const body = new URLSearchParams();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) body.append(m[1]!, m[2]!.replace(/&amp;/g, '&'));
  body.set('answer', answer);
  body.set('tap', tap);
  return body;
}
const live = { 'x-live': '1', 'sec-fetch-site': 'same-origin' };

test('One flat: his answer to each of its pairs, one click a pair as Same home? logs it, answered in place', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const pairs = fiction(raw);
  setStep(raw, 'p_a2', 'watching');
  const before = Number((raw.prepare(`SELECT COUNT(*) AS n FROM actions`).get() as { n: number }).n);
  const body = formOf(await html(env, FICTION), 0, 'same', 'tap-flat-0001');
  const res = await as(env, FICTION, { method: 'POST', body, headers: live });
  assert.equal(res.status, 200);
  const part = await res.text();
  assert.match(part, /^<section class="adpage" id="addr-a2801_chaussee-de-fiction_26" data-part>/, 'the page’s part, drawn anew: no reload');
  assert.match(part, /<b>One flat now\.<\/b> Its ads are one home\./);
  const clicks = raw.prepare(`SELECT kind, screen, json_extract(data, '$.pair') AS pair, json_extract(data, '$.answer') AS answer FROM actions WHERE id > ? ORDER BY id`).all(before) as Array<Record<string, unknown>>;
  assert.deepEqual(clicks.map((c) => ({ ...c })), [{ kind: 'same', screen: 'address', pair: pairs.a, answer: 'same' }], 'one normal answer for its one pair');
  assert.equal((raw.prepare(`SELECT decided FROM match_candidates WHERE id = ?`).get(pairs.a) as { decided: string }).decided, 'same');
  const live1 = raw.prepare(`SELECT id FROM properties WHERE id IN ('p_a1', 'p_a2') AND merged_into IS NULL`).all() as Array<{ id: string }>;
  assert.equal(live1.length, 1, 'the two are one home');
  assert.equal((raw.prepare(`SELECT COUNT(*) AS n FROM steps WHERE step = 'watching'`).get() as { n: number }).n, 1, 'his status stays on the home he gave it to');
  assert.match(part, /<h2>3 flats, by price and energy label<\/h2>/);
  // The same tap again (a second press, a retry): nothing more.
  await as(env, FICTION, { method: 'POST', body, headers: live });
  assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS n FROM actions WHERE id > ?`).get(before) as { n: number }).n), 1, 'one tap, one click');
  // Without script: the form posts, and the address says what it did.
  const plain = await as(env, FICTION, { method: 'POST', body: formOf(await html(env, FICTION), 0, 'same', 'tap-flat-0002'), redirect: 'manual' });
  assert.equal(plain.status, 303);
  assert.match(plain.headers.get('location') ?? '', /^\/address\/2801\/chaussee-de-fiction\/26\?from=all&did=same&n=1&of=1&t=\d{13}$/);
  assert.match(await html(env, plain.headers.get('location')!), /<b>One flat now\.<\/b>/);
});

test('Not the same: each pair of the flat is two homes, and they are flats of their own', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const pairs = fiction(raw);
  const page = await html(env, FICTION);
  const part = await (await as(env, FICTION, { method: 'POST', body: formOf(page, 1, 'different', 'tap-apart-001'), headers: live })).text();
  assert.match(part, /<b>Kept apart\.<\/b>/);
  assert.deepEqual({ ...(raw.prepare(`SELECT decided, apart FROM match_candidates WHERE id = ?`).get(pairs.b) as object) }, { decided: 'different', apart: 1 });
  assert.match(part, /<h2>4 flats, by price and energy label<\/h2>/, 'p_b1 and p_b2: a flat each now');
  assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS n FROM properties WHERE id IN ('p_b1', 'p_b2') AND merged_into IS NULL`).get() as { n: number }).n), 2);
});

test('an answer drawn for another address, or with a pair it does not hold, changes nothing', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const pairs = fiction(raw);
  home(raw, 'p_v1', { postcode: '1050', street: 'Rue Test', number: '3', box: '1' });
  home(raw, 'p_v2', { postcode: '1050', street: 'Rue Test', number: '3', box: '2' });
  const elsewhere = pair(raw, 'p_v1', 'p_v2');
  const body = formOf(await html(env, FICTION), 0, 'same', 'tap-other-001');
  body.append('pair', String(elsewhere));
  body.set(`ads_${elsewhere}`, 'site-a:p_v1|site-a:p_v2');
  const before = Number((raw.prepare(`SELECT COUNT(*) AS n FROM actions`).get() as { n: number }).n);
  assert.equal((await as(env, FICTION, { method: 'POST', body, headers: live })).status, 409);
  assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS n FROM actions`).get() as { n: number }).n), before);
  assert.equal((raw.prepare(`SELECT decided FROM match_candidates WHERE id = ?`).get(pairs.a) as { decided: string | null }).decided, null);
  const many = new URLSearchParams({ answer: 'same', tap: 'tap-many-0001' });
  for (let i = 1; i <= MOST_PAIRS + 1; i++) many.append('pair', String(i));
  assert.equal((await as(env, FICTION, { method: 'POST', body: many, headers: live })).status, 400);
});

// ---------------------------------------------------------------- a flat answered in steps

/** Six homes at Fiction 26, one price and label, and the 15 pairs the rules raised between them. */
function sixHomes(db: DatabaseSync): number[] {
  for (let i = 1; i <= 6; i++) home(db, `p_f${i}`, { box: String(i), price: 410000, epc: 'D' });
  const ids: number[] = [];
  for (let i = 1; i <= 6; i++) for (let j = i + 1; j <= 6; j++) ids.push(pair(db, `p_f${i}`, `p_f${j}`));
  return ids;
}
/** The form of the next step in what a page drew, as his page would send it; null when none is left. */
function stepOf(page: string, tap: string): URLSearchParams | null {
  const form = /<form class="one"[^>]* data-step>([\s\S]*?)<\/form>/.exec(page)?.[1];
  if (!form) return null;
  const body = new URLSearchParams();
  for (const m of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) body.append(m[1]!, m[2]!.replace(/&amp;/g, '&'));
  body.set('answer', /<button class="btn" name="answer" value="([a-z]+)">/.exec(form)![1]!);
  body.set('tap', tap);
  return body;
}
const toldIn = (page: string) => /<span class="said"><span>([\s\S]*?)<\/span><\/span>/.exec(page)?.[1] ?? '';
const clicksSince = (db: DatabaseSync, after: number) => db.prepare(`SELECT kind, screen, json_extract(data, '$.pair') AS pair, json_extract(data, '$.answer') AS answer
  FROM actions WHERE id > ? ORDER BY id`).all(after) as Array<{ kind: string; screen: string; pair: number; answer: string }>;
const lastAction = (db: DatabaseSync) => Number((db.prepare(`SELECT COALESCE(MAX(id), 0) AS n FROM actions`).get() as { n: number }).n);
const liveHomes = (db: DatabaseSync) => Number((db.prepare(`SELECT COUNT(*) AS n FROM properties WHERE id LIKE 'p_f%' AND merged_into IS NULL`).get() as { n: number }).n);

test('a flat of six homes, 15 pairs: four at a time, his page sending each step in place as the last comes back, each within his 20 calls', async () => {
  const { env, raw, calls } = testDb({ anywhere: true });
  const ids = sixHomes(raw);
  const after = lastAction(raw);
  const page = await html(env, FICTION);
  assert.match(page, /One flat, six ads/);
  let body: URLSearchParams | null = formOf(page, 0, 'same', 'tap-six-step-1');
  assert.equal(body.getAll('pair').length, 15);
  const told: string[] = [], spent: number[] = [];
  let part = '';
  for (let n = 2; body; n++) {
    calls();
    const res = await as(env, FICTION, { method: 'POST', body, headers: live });
    spent.push(calls());
    assert.equal(res.status, 200);
    part = await res.text();
    assert.match(part, /^<section class="adpage" id="addr-a2801_chaussee-de-fiction_26" data-part>/, 'each step: the part drawn anew, no reload');
    told.push(toldIn(part));
    if (n === 2) {
      assert.match(part, /<button class="btn" name="answer" value="same">One flat: the 11 left<\/button><\/form><\/section>/, 'the next step where the flat’s answers were');
      assert.equal((part.match(/<form class="one"/g) ?? []).length, 1, 'no other answer for those homes meanwhile');
    }
    body = stepOf(part, `tap-six-step-${n}`);
  }
  assert.deepEqual(told, ['<b>4 of 15 pairs answered</b>, 11 left.', '<b>8 of 15 pairs answered</b>, 7 left.', '<b>12 of 15 pairs answered</b>, 3 left.',
    '<b>One flat now.</b> Its ads are one home.']);
  assert.ok(spent.every((n) => n <= 20), `${spent.join(', ')} calls a step: within his 20`);
  assert.equal(liveHomes(raw), 1, 'six homes are one');
  const clicks = clicksSince(raw, after);
  assert.deepEqual(clicks.map((c) => c.pair).sort((a, b) => a - b), ids, 'one normal answer a pair, each pair once');
  assert.ok(clicks.every((c) => c.kind === 'same' && c.screen === 'address' && c.answer === 'same'));
  assert.ok(!stepOf(part, 'x'), 'nothing left to send');
});

test('without script, each tap sends one step: the page comes back saying how many are left, with the tap for them', async () => {
  const { env, raw, calls } = testDb({ anywhere: true });
  const ids = sixHomes(raw);
  const after = lastAction(raw);
  let body: URLSearchParams | null = formOf(await html(env, FICTION), 0, 'same', 'tap-plain-step-1');
  const told: string[] = [], spent: number[] = [];
  for (let n = 2; body; n++) {
    calls();
    const res = await as(env, FICTION, { method: 'POST', body, redirect: 'manual' });
    spent.push(calls());
    assert.equal(res.status, 303);
    const to = res.headers.get('location')!;
    const page = await html(env, to);
    told.push(toldIn(page));
    body = stepOf(page, `tap-plain-step-${n}`);
    if (body) assert.match(to, /&left=\d+(\.\d+)*&flat=p_f1(\.p_f\d)+$/);
  }
  assert.deepEqual(told, ['<b>4 of 15 pairs answered</b>, 11 left.', '<b>8 of 15 pairs answered</b>, 7 left.', '<b>12 of 15 pairs answered</b>, 3 left.',
    '<b>One flat now.</b> Its ads are one home.']);
  assert.ok(spent.every((n) => n <= 20), `${spent.join(', ')} calls a step`);
  assert.equal(liveHomes(raw), 1);
  assert.deepEqual(clicksSince(raw, after).map((c) => c.pair).sort((a, b) => a - b), ids);
});

test('a step that fails leaves the pairs before it answered; the tap again goes on from there, no pair answered twice', async (t) => {
  const { env, raw, between } = testDb({ anywhere: true });
  const ids = sixHomes(raw);
  const after = lastAction(raw);
  const first = await (await as(env, FICTION, { method: 'POST', body: formOf(await html(env, FICTION), 0, 'same', 'tap-fail-step-1'), headers: live })).text();
  const second = stepOf(first, 'tap-fail-step-2')!;
  // The database gives way at the second pair of the second step.
  const logged: unknown[] = [];
  t.mock.method(console, 'error', (...said: unknown[]) => { logged.push(said); });
  between(/INSERT INTO actions/, async () => { throw new Error('the database gave way'); }, 2);
  assert.equal((await as(env, FICTION, { method: 'POST', body: second, headers: live })).status, 500);
  assert.equal(logged.length, 1, 'kept in the Worker’s log');
  assert.equal(clicksSince(raw, after).length, 5, 'four, and the first of the step that failed: each its own answer');
  // His page still shows the second step's form, as it was: sent again (the same tap, as his page
  // retries it), the pair already answered is not answered again.
  let part = await (await as(env, FICTION, { method: 'POST', body: second, headers: live })).text();
  assert.equal(toldIn(part), '<b>8 of 15 pairs answered</b>, 7 left.');
  // Or his own tap on it again, a new tap: the answers that stand are not given twice either.
  part = await (await as(env, FICTION, { method: 'POST', body: stepOf(first, 'tap-fail-step-2b')!, headers: live })).text();
  assert.equal(toldIn(part), '<b>8 of 15 pairs answered</b>, 7 left.');
  for (let n = 3, body = stepOf(part, 'tap-fail-step-3'); body; n++) {
    part = await (await as(env, FICTION, { method: 'POST', body, headers: live })).text();
    body = stepOf(part, `tap-fail-step-${n + 1}`);
  }
  assert.equal(toldIn(part), '<b>One flat now.</b> Its ads are one home.');
  assert.deepEqual(clicksSince(raw, after).map((c) => c.pair).sort((a, b) => a - b), ids, 'each pair once');
});

test('Not the same, in steps: every pair two homes, each home a flat of its own', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const ids = sixHomes(raw);
  const after = lastAction(raw);
  let part = await (await as(env, FICTION, { method: 'POST', body: formOf(await html(env, FICTION), 0, 'different', 'tap-apart-step-1'), headers: live })).text();
  assert.match(part, /<button class="btn" name="answer" value="different">Not the same: the 11 left<\/button>/);
  for (let n = 2, body = stepOf(part, 'tap-apart-step-2'); body; n++) {
    part = await (await as(env, FICTION, { method: 'POST', body, headers: live })).text();
    body = stepOf(part, `tap-apart-step-${n + 1}`);
  }
  assert.equal(toldIn(part), '<b>Kept apart.</b> These ads are not asked about again.');
  assert.match(part, /<h2>6 flats, by price and energy label<\/h2>/);
  assert.equal(liveHomes(raw), 6);
  const clicks = clicksSince(raw, after);
  assert.deepEqual(clicks.map((c) => c.pair).sort((a, b) => a - b), ids);
  assert.ok(clicks.every((c) => c.answer === 'different'));
});

test('a pair refused in an early step is said at the end, with how many of the flat’s pairs stand', async () => {
  const { env, raw } = testDb({ anywhere: true });
  const ids = sixHomes(raw);
  let part = '';
  let body: URLSearchParams | null = formOf(await html(env, FICTION), 0, 'same', 'tap-said-step-1');
  // The second pair's ads change after the page was drawn (another ad in p_f3, as the run might
  // place it): that pair is not answered, as on its own page; the others are.
  raw.prepare(`UPDATE match_candidates SET ads_b = '["site-a:p_f3","site-e:p_f3"]' WHERE id = ?`).run(ids[1]);
  for (let n = 2; body; n++) {
    part = await (await as(env, FICTION, { method: 'POST', body, headers: live })).text();
    body = stepOf(part, `tap-said-step-${n}`);
  }
  assert.equal(toldIn(part), '14 of 15 pairs answered. <b>Nothing changed.</b> These ads changed while you answered; this is how they stand now.');
});

// ---------------------------------------------------------------- his answers stand

/** Avenue du Dessin 12: six homes and no box, four at one price and two at another, one label, and
 *  the 15 pairs the rules raised between them. */
const DESSIN = '/address/2100/avenue-du-dessin/12';
const W = ['p_w1', 'p_w2', 'p_w3', 'p_w4', 'p_w5', 'p_w6'];
function dessin(db: DatabaseSync): void {
  W.forEach((id, i) => home(db, id, { postcode: '2100', street: 'Avenue du Dessin', number: '12', slot: i, price: i < 4 ? 365000 : 385000, epc: 'D' }));
  for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) pair(db, W[i]!, W[j]!);
}
const pairOf = (db: DatabaseSync, x: string, y: string) =>
  Number((db.prepare(`SELECT id FROM match_candidates WHERE a = ? AND b = ?`).get(...[x, y].sort()) as { id: number }).id);
/** His Two homes on the pair of these two, from its own page in Same home?, about their ads as they are. */
async function twoHomes(env: Env, db: DatabaseSync, x: string, y: string, tap: string): Promise<number> {
  const id = pairOf(db, x, y);
  const row = db.prepare(`SELECT ads_a, ads_b FROM match_candidates WHERE id = ?`).get(id) as { ads_a: string; ads_b: string };
  const side = (raw: string) => (JSON.parse(raw) as string[]).join(',');
  const res = await as(env, `/same/${id}`, { method: 'POST', body: new URLSearchParams({ answer: 'different', ads_a: side(row.ads_a), ads_b: side(row.ads_b), tap }), headers: live });
  assert.equal(res.status, 200, await res.text());
  assert.equal((db.prepare(`SELECT decided FROM match_candidates WHERE id = ?`).get(id) as { decided: string }).decided, 'different');
  return id;
}
/** What his answers are: every click, every pair as it stands, every home and where its ads are. */
const answers = (db: DatabaseSync) => JSON.stringify([
  db.prepare(`SELECT id, kind, data FROM actions ORDER BY id`).all(),
  db.prepare(`SELECT id, decided, decided_at, his_at, apart, ads_a, ads_b, later_at, ended_by FROM match_candidates ORDER BY id`).all(),
  db.prepare(`SELECT id, merged_into FROM properties ORDER BY id`).all(),
  db.prepare(`SELECT key, property_id FROM listings ORDER BY key`).all(),
]);
const SPLIT_SAID = '<b>Not joined.</b> You answered that two of these ads are two homes; change that answer first.';

test('his Two homes stands: the flat that holds both homes keeps its place and Not the same, with no answer that joins it; the page writes no answer; the other flat keeps both', async () => {
  const { env, raw } = testDb({ anywhere: true });
  dessin(raw);
  const open = await html(env, DESSIN);   // a page left open from before his answer
  assert.match(open, /One flat, four ads/);
  await twoHomes(env, raw, 'p_w1', 'p_w2', 'tap-dessin-two-1');
  const before = answers(raw);
  const page = await html(env, DESSIN);
  assert.equal(answers(raw), before, 'opening the address writes no answer');
  assert.match(page, /<h2>2 flats, by price and energy label<\/h2>/, 'the four keep their place as one flat by price and label');
  const flats = page.split('<section class="flat"').slice(1);
  assert.match(flats[0]!, /<b>€ 365\.000<\/b>/);
  assert.equal((flats[0]!.match(/<li><a href="\/p\/p_w\d">/g) ?? []).length, 4);
  assert.ok(!flats[0]!.includes('value="same"'), 'no answer that would join two homes he called two homes');
  assert.match(flats[0]!, /<p class="fnote">You said two of these are different homes: the rest are answered side by side in <a href="\/same\/at\/2100\/avenue-du-dessin\/12">Same home\?<\/a><\/p><form class="one"/,
    'one plain line, to where Same home? asks the rest: the address’s screen');
  assert.match(flats[0]!, /<button class="btn line" name="answer" value="different">Not the same<\/button><\/form><\/section>/, 'Not the same, as on every flat');
  assert.ok(!/class="[^"]*\bsplit\b/.test(page), 'nothing here takes the class of the lists’ list-and-detail layout, which wide screens draw as a grid and the page’s script looks for');
  assert.equal(formOf(page, 0, 'different', 'x').getAll('pair').length, 5, 'Not the same: the five pairs of the four that he has not called two homes');
  assert.match(flats[1]!, /<b>€ 385\.000<\/b>[\s\S]*<button class="btn" name="answer" value="same">One flat, two ads<\/button><button class="btn line" name="answer" value="different">Not the same<\/button>/,
    'the other flat keeps both answers');
  assert.ok(!flats[1]!.includes('class="fnote"'));
  assert.match(page, /<p class="quiet1">1 question here waits in <a href="\/same\/at\/2100\/avenue-du-dessin\/12">Same home\?<\/a><\/p>/,
    'the eight pairs between the two flats are one question, the address’s screen; the four’s own are its line’s');
  assert.equal(answers(raw), before, 'nor does drawing it again');

  // The other flat's One flat stands as before.
  const part = await (await as(env, DESSIN, { method: 'POST', body: formOf(page, 1, 'same', 'tap-dessin-one-1'), headers: live })).text();
  assert.match(part, /<b>One flat now\.<\/b>/);
  assert.equal(Number((raw.prepare(`SELECT COUNT(*) AS n FROM properties WHERE id IN ('p_w5', 'p_w6') AND merged_into IS NULL`).get() as { n: number }).n), 1);
  assert.ok(!part.split('<section class="flat"')[1]!.includes('value="same"'), 'and the four still have no answer that joins them');
  assert.match(part, /<p class="quiet1">1 question here waits in <a href="\/same\/at\/2100\/avenue-du-dessin\/12">Same home\?<\/a><\/p>/,
    'the part an answer draws anew counts what waits as the page does');
  assert.equal(railOf(part), '1', 'and its rail the same');
});

test('his Two homes at an address with more homes than one screen shows: the rest of the flat are answered one pair at a time, from the first that waits', async () => {
  const { env, raw } = testDb({ anywhere: true });
  chain(raw, MOST_COLUMNS);   // with the flat's three, more homes than one screen shows side by side
  ['p_f1', 'p_f2', 'p_f3'].forEach((id, i) => home(raw, id, { box: `f${i}`, price: 500000, epc: 'A' }));
  for (const [x, y] of [['p_f1', 'p_f2'], ['p_f1', 'p_f3'], ['p_f2', 'p_f3']] as const) pair(raw, x, y);
  await twoHomes(env, raw, 'p_f1', 'p_f2', 'tap-flat-two-1');
  // His Not sure on the flat's first pair: it waits no more, and the line goes to the next.
  const first = pairOf(raw, 'p_f1', 'p_f3');
  const row = raw.prepare(`SELECT ads_a, ads_b FROM match_candidates WHERE id = ?`).get(first) as { ads_a: string; ads_b: string };
  const later = await as(env, `/same/${first}`, { method: 'POST', headers: live, body: new URLSearchParams({ answer: 'later', tap: 'tap-flat-later-1',
    ads_a: (JSON.parse(row.ads_a) as string[]).join(','), ads_b: (JSON.parse(row.ads_b) as string[]).join(',') }) });
  assert.equal(later.status, 200, await later.text());
  // Another address's screen, which is not this flat's.
  ['p_s1', 'p_s2', 'p_s3'].forEach((id, i) => home(raw, id, { postcode: '1000', street: 'Rue de la Loi', number: '16', box: String(i + 1), price: 300000 + i * 1000 }));
  pair(raw, 'p_s1', 'p_s2');
  pair(raw, 'p_s2', 'p_s3');
  const flat = (await html(env, FICTION)).split('<section class="flat"').slice(1).find((f) => f.includes('href="/p/p_f1"'))!;
  assert.match(flat, new RegExp(`<p class="fnote">You said two of these are different homes: the rest are answered one pair at a time in <a href="/same/${pairOf(raw, 'p_f2', 'p_f3')}">Same home\\?</a></p>`),
    'no screen of the address: the first of its pairs that waits, on its own page');
});

test('a tap from a page drawn before his Two homes is refused whole: nothing joined, nothing written, and the page says why', async () => {
  const { env, raw } = testDb({ anywhere: true });
  dessin(raw);
  const open = await html(env, DESSIN);
  await twoHomes(env, raw, 'p_w1', 'p_w2', 'tap-dessin-two-2');
  const before = answers(raw);
  const res = await as(env, DESSIN, { method: 'POST', body: formOf(open, 0, 'same', 'tap-dessin-stale-1'), headers: live });
  assert.equal(res.status, 200);
  const part = await res.text();
  assert.equal(toldIn(part), SPLIT_SAID);
  assert.equal(answers(raw), before, 'not one of its six pairs answered');
  assert.ok(!part.split('<section class="flat"')[1]!.includes('value="same"'));
  // Without script, the same.
  const plain = await as(env, DESSIN, { method: 'POST', body: formOf(open, 0, 'same', 'tap-dessin-stale-2'), redirect: 'manual' });
  assert.equal(plain.status, 303);
  assert.match(plain.headers.get('location')!, /&did=same&n=0&of=6&t=\d{13}&said=answered_two$/);
  assert.equal(toldIn(await html(env, plain.headers.get('location')!)), SPLIT_SAID);
  assert.equal(answers(raw), before);
  // Not the same goes with his word: its five pairs are two homes (a step of four, then one), each home a flat of its own.
  let apart = await (await as(env, DESSIN, { method: 'POST', body: formOf(await html(env, DESSIN), 0, 'different', 'tap-dessin-apart-1'), headers: live })).text();
  for (let n = 2, body = stepOf(apart, 'tap-dessin-apart-2'); body; n++) {
    apart = await (await as(env, DESSIN, { method: 'POST', body, headers: live })).text();
    body = stepOf(apart, `tap-dessin-apart-${n + 1}`);
  }
  assert.equal(toldIn(apart), '<b>Kept apart.</b> These ads are not asked about again.');
  assert.match(apart, /<h2>5 flats, by price and energy label<\/h2>/);
});

test('his Two homes holds for the homes a merge has taken its ads into, whichever two homes the pair was raised between', async () => {
  const { env, raw } = testDb({ anywhere: true });
  dessin(raw);
  await twoHomes(env, raw, 'p_w1', 'p_w2', 'tap-dessin-two-3');
  // The run then finds p_w2 is p_w3: its ad, of which he said it is not p_w1's home, is in p_w3 now.
  const res = await post(env, '/api/ingest', { run: { id: 'r_merge', kind: 'normal', started: NOW - 60_000, finished: NOW - 30_000 }, merges: [{ from: 'p_w2', into: 'p_w3', rule: 'address' }] });
  assert.equal(res.status, 200, await res.text());
  assert.equal((raw.prepare(`SELECT property_id FROM listings WHERE key = 'site-a:p_w2'`).get() as { property_id: string }).property_id, 'p_w3');
  const before = answers(raw);
  const page = await html(env, DESSIN);
  assert.equal(answers(raw), before);
  const flats = page.split('<section class="flat"').slice(1);
  assert.deepEqual([...flats[0]!.matchAll(/<li><a href="\/p\/(p_w\d)">/g)].map((m) => m[1]), ['p_w1', 'p_w3', 'p_w4']);
  assert.ok(!flats[0]!.includes('value="same"'), 'p_w1 and p_w3 hold the two ads he called two homes');
  assert.match(flats[0]!, /<p class="fnote">You said two of these are different homes/);
  assert.match(flats[0]!, /value="different">Not the same<\/button>/);
  assert.match(flats[1]!, /One flat, two ads/);
});

test('a join partway stops where his Two homes, given meanwhile, would be gone against: the page offers no next step, and a step sent anyway joins nothing', async () => {
  const { env, raw } = testDb({ anywhere: true });
  sixHomes(raw);
  const after = lastAction(raw);
  const first = await as(env, FICTION, { method: 'POST', body: formOf(await html(env, FICTION), 0, 'same', 'tap-stop-step-1'), redirect: 'manual' });
  const back = first.headers.get('location')!;
  const drawn = await html(env, back);
  assert.equal(toldIn(drawn), '<b>4 of 15 pairs answered</b>, 11 left.');
  const next = stepOf(drawn, 'tap-stop-step-2')!;   // the next step, as his page holds it
  // Meanwhile, in Same home?: p_f6 is not the home of p_f1's ad, which the first step joined.
  await twoHomes(env, raw, 'p_f1', 'p_f6', 'tap-stop-two-1');
  const before = answers(raw);
  const page = await html(env, back);
  assert.equal(answers(raw), before, 'the page writes no answer');
  assert.equal(stepOf(page, 'x'), null, 'no next step');
  assert.ok(!page.includes('value="same"'), 'nor any other answer that joins');
  assert.equal(toldIn(page), `4 of 15 pairs answered. ${SPLIT_SAID}`);
  // The step his page held, sent anyway: nothing of it is answered.
  const res = await as(env, FICTION, { method: 'POST', body: next, headers: live });
  assert.equal(res.status, 200);
  const part = await res.text();
  assert.equal(toldIn(part), `4 of 15 pairs answered. ${SPLIT_SAID}`);
  assert.equal(stepOf(part, 'x'), null);
  assert.equal(answers(raw), before);
  assert.equal(clicksSince(raw, after).filter((c) => c.answer === 'same').length, 4, 'the four answered before stand, each its own answer');
});
