// The owner's alone: Same home?, the sources and the run's
// week, the floor and the line of How the judges do, and the runs' own numbers. Anyone else finds no
// such page, the same answer as an address nothing lives at, and nothing of them on the pages they
// do see. The owner sets the numbers of any hunt the site holds, one they are not in too.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { addressKey, addressParts } from '../lib/address.ts';
import { browse, INPUT, seedHunt, seedPerson, seedPlaces, session, testDb } from '../lib/testdb.ts';
import { SCHOOL } from '../lib/places-fixture.ts';
import { huntNumbers } from '../numbers.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
const NOW = Date.now();
const MIN = 60_000;
const DAY = 86_400_000;
const WATERLOO = '/address/2000/chaussee-du-modele/60';
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

function add(raw: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
}

/** A flat at Chaussée du Modèle 60, with one ad, judged alike in the owner's hunt and Mom's. */
function home(raw: DatabaseSync, id: string, box: string, tier = 'maybe', score = 60): void {
  const key = addressKey('2000', ...addressParts('Chaussée du Modèle', '60', box));
  add(raw, 'properties', { id, postcode: '2000', street: 'Chaussée du Modèle', number: '60', box, type: 'apartment', bedrooms: 2, living_m2: 80,
    price: 250000, status: 'for_sale', first_seen: NOW - DAY, last_seen: NOW - DAY, address_key: key, address_slot: 0 });
  add(raw, 'listings', { key: `site-a:${id}`, property_id: id, source: 'site-a', source_id: id, url: `https://x/${id}`,
    data: JSON.stringify({ photos: [`https://x/${id}.jpg`] }), hash: 'h', row_hash: 'r', price: 250000, first_seen: NOW - DAY, last_seen: NOW - DAY });
  for (const hunt of [OWNER_HUNT, MOMS]) {
    add(raw, 'verdicts', { id: `${id}:r_0:final:${hunt}`, hunt_id: hunt, property_id: id, run_id: 'r_0', at: NOW - DAY, stage: 'final', tier, score,
      why: 'why', input_hash: INPUT.hash, judge_version: 'jv', models: 't' });
  }
}

/** The owner; Mom & Dad's hunt, Mom and Dad in it for themselves and the owner helping unless
 *  `helping` is false; two flats at one address with a pair of their ads waiting in Same home?, and
 *  an opportunity under the floor that both hunts answered. The sources were last read 40 minutes
 *  ago, when Site E failed, and a run failed this week. */
function seeded(o: { helping?: boolean } = {}): Made & { pair: number } {
  const made = testDb();
  const { raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 1], ...(o.helping === false ? [] : [[OWNER, false, 1] as [string, boolean, number]])] });
  add(raw, 'runs', { id: 'r_p', kind: 'normal', started: NOW - DAY, finished: NOW - DAY + 10 * MIN, status: 'done' });
  add(raw, 'runs', { id: 'r_0', kind: 'normal', started: NOW - 40 * MIN, finished: NOW - 30 * MIN, status: 'done' });
  add(raw, 'runs', { id: 'r_f', kind: 'normal', started: NOW - 2 * DAY, finished: NOW - 2 * DAY, status: 'failed' });
  for (const run of ['r_p', 'r_0']) {   // Site E failed two runs running: a source that needs a look
    add(raw, 'source_health', { run_id: run, source: 'site-a', requests: 3, results: 3, parse_failures: 0, blocks: 0, outcome: 'ok' });
    add(raw, 'source_health', { run_id: run, source: 'site-e', requests: 3, results: 0, parse_failures: 0, blocks: 0, outcome: 'error', detail: 'down' });
  }
  add(raw, 'inputs', { hash: INPUT.hash, json: INPUT.json, at: NOW - DAY });
  home(raw, 'p_a', '1');
  home(raw, 'p_b', '2');
  home(raw, 'p_c', '3', 'opportunity', 70);
  const ads = (id: string) => JSON.stringify([`site-a:${id}`]);
  const pair = Number((raw.prepare(`INSERT INTO match_candidates (a, b, reason, at, ads_a, ads_b) VALUES ('p_a', 'p_b', 'same address', ?, ?, ?) RETURNING id`)
    .get(NOW - DAY, ads('p_a'), ads('p_b')) as { id: number }).id);
  for (const [hunt, person] of [[OWNER_HUNT, OWNER], [MOMS, MOM]] as const) {
    add(raw, 'reactions', { property_id: 'p_c', verdict_id: `p_c:r_0:final:${hunt}`, at: NOW - DAY + MIN, thumb: 1, hunt_id: hunt, person_id: person });
  }
  return { ...made, pair };
}

const look = async (env: Env, path: string, person = OWNER) => browse(env, path, { headers: { cookie: await session(env, person) } });
const send = async (env: Env, path: string, fields: Record<string, string>, person = OWNER) =>
  browse(env, path, { method: 'POST', body: new URLSearchParams(fields), headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
/** A response as it reads, without what changes at every draw: the script's nonce. */
const asRead = async (res: Response) => ({ status: res.status, body: (await res.text()).replace(/nonce="[^"]*"/g, '') });
/** What Same home? writes: its pairs and their answers, the joins, and every tap logged. */
const sameState = (raw: DatabaseSync) => JSON.stringify([
  raw.prepare('SELECT * FROM match_candidates ORDER BY id').all(), raw.prepare('SELECT COUNT(*) AS n FROM joins').get(), raw.prepare('SELECT COUNT(*) AS n FROM actions').get(),
]);

test('nobody but the owner reaches Same home?: each of its addresses is no such page', async () => {
  const { env, raw, pair } = seeded();
  const before = sameState(raw);
  const answer = { answer: 'same', pair: String(pair), [`ads_${pair}`]: 'site-a:p_a|site-a:p_b' };
  const cases: Array<[string, Record<string, string> | null]> = [
    ['/same', null], ['/same/answers', null], [`/same/${pair}`, null], [`/same/${pair}`, answer],
    ['/same/at/2000/chaussee-du-modele/60', null], ['/same/at/2000/chaussee-du-modele/60', answer],
    ['/p/p_a/separate', { home: 'p_a', listing: 'site-a:p_b' }], [WATERLOO, answer],
  ];
  for (const [path, fields] of cases) {
    const got = fields ? await send(env, path, fields, MOM) : await look(env, path, MOM);
    const none = fields ? await send(env, '/no-such-page', fields, MOM) : await look(env, '/no-such-page', MOM);
    assert.deepEqual(await asRead(got), await asRead(none), `${fields ? 'POST' : 'GET'} ${path}`);
  }
  assert.equal(sameState(raw), before, 'nothing of Same home? changes');
  assert.equal((await look(env, '/same/answers')).status, 200, 'the owner still reaches it');
});

test('a member\'s pages say nothing of Same home?, and read none of its pairs', async () => {
  const { env, pair, between } = seeded();
  const left = `${WATERLOO}?t=${Date.now()}&did=same&n=0&of=1&left=${pair}`;
  // The owner's own pages ask the question, so the seed is one Same home? would ask about.
  assert.match(await (await look(env, '/p/p_a')).text(), /Same home as this ad\?/);
  assert.match(await (await look(env, WATERLOO)).text(), /Not the same/);
  assert.match(await (await look(env, '/settings')).text(), /Same home\?/);
  let read = false;
  between(/match_candidates/, async () => { read = true; });
  for (const path of ['/', '/p/p_a', '/settings', WATERLOO, left]) {
    const res = await look(env, path, MOM);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.doesNotMatch(html, /Same home/, path);
    assert.doesNotMatch(html, /Not this home/, path);
    assert.doesNotMatch(html, /Not the same|One flat|pairs answered/, path);
  }
  assert.equal(read, false, 'no page of hers reads a pair');
});

test('a member\'s Not found pages name none of the owner\'s pages', async () => {
  // A page with no rail (notFound, noSuchPage, and index.ts's own "Not found") kept the rail foot's Same home? and
  // Health, so on a computer a member's Not found linked to both, each another Not found. The rows now need a rail
  // that is the owner's: they fail closed.
  const { env } = seeded();
  for (const path of ['/no-such-page', '/health', '/numbers', '/hunts', '/same/answers', '/p/nope']) {
    const res = await look(env, path, MOM);
    assert.equal(res.status, 404, path);
    const html = await res.text();
    assert.ok(!html.includes('/health'), `${path}: no Health`);
    assert.ok(!html.includes('/same/answers'), `${path}: no Same home?`);
  }
  assert.match(await (await look(env, '/settings')).text(), /href="\/same\/answers"[^>]*>Same home\?/, 'the owner\'s own pages keep them');
});

test('a member\'s Today says when the sources were checked, and nothing of them or of the runs', async () => {
  const { env, between } = seeded();
  assert.match(await (await look(env, '/')).text(), /Site E/, 'the owner\'s line names the source that failed');
  let read = false;
  between(/FROM source_health h JOIN runs r/, async () => { read = true; });   // the sources' report (store.ts healthHistory)
  const html = await (await look(env, '/', MOM)).text();
  assert.equal(read, false, 'her Today reads no source\'s report');
  assert.match(html, /<p class="quiet">Checked \d+ minutes ago\.<\/p>/, 'the line says when, and nothing else: no source, no trouble, no Details');
  for (const word of ['Site E', 'needs a look', 'hasn’t worked', 'failed', '/health']) assert.ok(!html.includes(word), word);
});

test('How the judges do, for a member: no floor and no line', async () => {
  const { env } = seeded();
  const owners = await (await look(env, '/judges')).text();
  assert.match(owners, /77 or more/);
  assert.match(owners, /under 77/);
  assert.match(owners, /your line/);
  assert.match(await (await look(env, '/')).text(), /your line/);
  for (const path of ['/judges', '/']) {
    const hers = await (await look(env, path, MOM)).text();
    assert.doesNotMatch(hers, /77 or more|under 77/, path);
    assert.doesNotMatch(hers, /your line/, path);
  }
  const hers = await (await look(env, '/judges', MOM)).text();
  assert.match(hers, /Opportunity/, 'her answers are still set against what the judges said');
});

test('the owner sets the search, the places and the numbers of a hunt they are not in; a hunt the site does not hold is no such page', async () => {
  const { env, raw } = seeded({ helping: false });
  raw.prepare('UPDATE hunts SET budget_share = 70 WHERE id = ?').run(OWNER_HUNT);
  // Its places: nobody else can set them, and without one the runs skip it.
  const hunts = await (await look(env, '/hunts')).text();
  assert.match(hunts, new RegExp(`<a class="link" href="/search\\?hunt=${MOMS}">Its search ›</a>`));
  assert.match(hunts, /No places yet: the runs skip this hunt until its search has one/);
  const page = await (await look(env, `/search/place/new?hunt=${MOMS}`)).text();
  assert.match(page, new RegExp(`<input type="hidden" name="hunt" value="${MOMS}">`));
  const placed = await send(env, '/search', { hunt: MOMS, part: 'place', placed: '0', place: '', name: 'School', limit: '3', add: 'Mechelen' });
  assert.equal(placed.status, 303);
  assert.match(placed.headers.get('location')!, new RegExp(`^/search/place/pl_[a-z]{8}\\?hunt=${MOMS}&placed=1$`));
  assert.match(await (await look(env, `/search?hunt=${MOMS}`)).text(), /Mom &amp; Dad’s homes/);
  // How the runs judge it, and its share: the owner's own hunt takes the rest.
  const res = await send(env, '/hunts', { do: 'numbers', hunt: MOMS, price_centre: '320000', price_per_km: '20000', share: '30' });
  assert.deepEqual([res.status, res.headers.get('location')], [303, `/hunts#${MOMS}`]);
  assert.deepEqual([(await huntNumbers(env, MOMS)).share, (await huntNumbers(env, MOMS)).priceCentre, (await huntNumbers(env, OWNER_HUNT)).share], [30, 320000, 70]);
  const after = await (await look(env, '/hunts')).text();
  assert.match(after, /70% of each run: what the others leave\./);
  assert.match(after, /<summary>A catch-up run<\/summary>[\s\S]*?<code>house start --hunt h_mom0000000 --budget 300 --finals 60<\/code>/, 'its homes are judged already');
  const none = await asRead(await look(env, '/no-such-page'));
  assert.deepEqual(await asRead(await look(env, '/search?hunt=h_nope000000')), none);
  assert.equal((await send(env, '/search', { hunt: 'h_nope000000', part: 'place', placed: '0', place: '', name: 'School', add: 'Mechelen' })).status, 403);
});

test('/numbers sends the owner to The search of the hunt it named; anyone else finds no such page', async () => {
  const { env } = seeded();
  for (const [path, to] of [['/numbers', '/search'], [`/numbers?hunt=${MOMS}`, `/search?hunt=${MOMS}`]] as const) {
    const res = await look(env, path);
    assert.deepEqual([res.status, res.headers.get('location')], [303, to]);
    assert.equal((await look(env, path, MOM)).status, 404);
  }
  assert.equal((await look(env, `/search?hunt=${MOMS}`)).status, 200);
});

// ---------------------------------------------------------------- Admin: the owner's pages, together
//
// In Settings, right after what the hunt wants, a group of the
// owner's alone, "Admin", with Same home?, Health and House hunts and people, each with the state it shows
// today. On a computer the rail
// lists the same three under the same name, after the hunt's rows, and ends with Settings, for everyone.
// Nothing is read for it that was not read before.

/** Settings' groups and rows, in order: each group's heading, then each row's address, without its query. */
const settingsOrder = (html: string) => [...html.split(/<main class="main"[^>]*>/)[1]!
  .matchAll(/<h2>([^<]+?)\s*(?:<\/h2>|<span)|<a class="item" href="([^"?]+)[^"]*"|action="\/logout"/g)].map((m) => m[1] ?? m[2] ?? 'logout');
/** The rail's foot, its rows up to Log out. */
const footOf = (html: string) => html.split('<div class="foot">')[1]!.split('<form method="post" action="/logout">')[0]!;
const adminOf = (html: string) => /<section id="admin"[\s\S]*?<\/section>/.exec(html)?.[0] ?? '';

test('Admin: the owner\'s Settings has Same home?, Health and House hunts and people in a group of their own, right after what the hunt wants', async () => {
  const { env } = seeded();
  const html = await (await look(env, '/settings')).text();
  assert.deepEqual(settingsOrder(html), ['What you want', '/guidance', '/search', '/taste', 'Admin', '/same/answers', '/health', '/hunts',
    'Your house hunts', `/settings/hunt/${OWNER_HUNT}`, `/settings/hunt/${MOMS}`, 'Pushes', 'The watcher', '/judges', 'Account', 'logout']);
  // "Admin, Only you": a pause between the two for a screen reader, as the h1 has one before its whose line.
  assert.match(html, /<section id="admin" class="group"><h2>Admin<span class="vh">,<\/span> <span class="only">Only you<\/span><\/h2>/);
  const admin = adminOf(html);
  assert.match(admin, /<a class="item" href="\/same\/answers"><span class="txt">Same home\?<small class="sug">[^<]+<\/small>/, 'a pair waits');
  assert.match(admin, /<a class="item" href="\/health"><span class="txt">Health<small class="bad">Site E needs a look, checked \d+ minutes ago<\/small>/);
  assert.match(admin, /<a class="item" href="\/hunts"><span class="txt">House hunts and people<small>2 house hunts, 3 people<\/small>/);
  const theirs = await (await look(env, `/settings?c=${MOMS}`)).text();
  assert.match(theirs, /<h2>What Mom &amp; Dad want<\/h2>/);
  const rows = (h: string) => [...adminOf(h).matchAll(/<a class="item" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(rows(theirs), rows(html), 'Admin is the whole site\'s: the same whichever hunt Settings shows');
  assert.deepEqual(rows(html), ['/same/answers', '/health', '/hunts']);
});

test('Admin, for a member: nothing of it in her Settings or her rail, on her pages or on a Not found; her rail ends with Settings', async () => {
  const { env } = seeded();
  for (const [path, status] of [['/settings', 200], ['/', 200], ['/judges', 200], ['/no-such-page', 404], ['/hunts', 404]] as const) {
    const res = await look(env, path, MOM);
    assert.equal(res.status, status, path);
    const html = await res.text();
    assert.ok(!/>Admin</.test(html) && !html.includes('Only you'), `${path}: no Admin`);
    for (const href of ['/same/answers', '/health', '/hunts', '/numbers']) assert.ok(!html.includes(`href="${href}`), `${path}: no ${href}`);
    const lit = path === '/settings' ? ' class="on" aria-current="page"' : '';
    assert.match(footOf(html), new RegExp(`<a href="/settings"${lit}>Settings</a>\\s*$`), `${path}: the rail ends with Settings, before Log out, lit on Settings alone`);
  }
  assert.deepEqual(settingsOrder(await (await look(env, '/settings', MOM)).text()), ['What you want', '/guidance', '/search', '/taste', 'The watcher', '/judges', 'Account', 'logout']);
});

test('Admin, for a member in two hunts: nothing of it on any page of theirs, the switch, a hunt\'s own settings and a page drawn for the other hunt included', async () => {
  // A gate that let through members in two or more hunts passed every test
  // that had only Mom, in one. Dad, here, is in Mom & Dad's and a hunt of his own.
  const { env, raw } = seeded();
  const DADS = 'h_dad0000000';
  seedHunt(raw, { id: DADS, name: 'Dad', members: [[DAD, true, 1]] });
  for (const path of ['/', '/settings', `/settings?c=${MOMS}`, `/settings?c=${DADS}`, '/switch', `/settings/hunt/${MOMS}`, `/guidance?c=${MOMS}`, `/judges?c=${DADS}`, '/no-such-page']) {
    const res = await look(env, path, DAD);
    assert.equal(res.status, path === '/no-such-page' ? 404 : 200, path);
    const html = await res.text();
    assert.ok(!/>Admin</.test(html) && !html.includes('Only you') && !html.includes('rail-admin'), `${path}: no Admin`);
    for (const href of ['/same/answers', '/health', '/hunts', '/numbers']) assert.ok(!html.includes(`href="${href}`), `${path}: no ${href}`);
  }
});

test('the owner\'s Not found draws nothing of Admin either: it has no rail', async () => {
  const { env } = seeded();
  const res = await look(env, '/no-such-page');
  assert.equal(res.status, 404);
  const foot = footOf(await res.text());
  assert.ok(!foot.includes('Admin'), 'no label');
  for (const href of ['/same/answers', '/health', '/hunts']) assert.ok(!foot.includes(`href="${href}`), href);
  assert.match(foot, /<a href="\/settings">Settings<\/a>\s*$/);
});

test('Admin in the rail: its three under its label, after the hunt\'s rows, the page open marked; then Settings, lit on Settings alone', async () => {
  const { env } = seeded();
  const foot = footOf(await (await look(env, '/health')).text());
  const rows = [...foot.matchAll(/<a href="([^"?]+)[^"]*"([^>]*)>([^<]+)/g)].map((m) => [m[1], m[3], /aria-current="page"/.test(m[2]!)]);
  assert.deepEqual(rows, [['/guidance', 'Guidance', false], ['/search', 'The search', false], ['/taste', 'Teach it your taste', false], ['/judges', 'How the judges do', false],
    ['/same/answers', 'Same home?', false], ['/health', 'Health', true], ['/hunts', 'House hunts and people', false], ['/settings', 'Settings', false]]);
  // The label names the group, so a screen reader says "Admin, group" once, not the label and then the group.
  assert.match(foot, /<p class="rl" id="rail-admin" aria-hidden="true">Admin<\/p><div role="group" aria-labelledby="rail-admin"><a href="\/same\/answers"/, 'the label, then the group');
  assert.match(foot, new RegExp(`</div><a href="/settings\\?c=${OWNER_HUNT}">Settings</a>`), 'Settings after the group, for the rail\'s hunt, with no data-tab');
  const hunts = await (await look(env, '/hunts')).text();
  assert.match(hunts, /<body class="[^"]*" data-tab="hunts">/, 'House hunts and people has a key of its own');
  assert.match(footOf(hunts), /<a href="\/hunts" class="on" aria-current="page" data-tab="hunts">House hunts and people<\/a>/);
  assert.match(hunts, /<a href="\/settings" class="on" aria-current="page" data-tab="settings">/, 'and on a phone it lights the Settings tab');
  assert.match(footOf(await (await look(env, '/settings')).text()), new RegExp(`<a href="/settings\\?c=${OWNER_HUNT}" class="on" aria-current="page">Settings</a>`));
});

test('the rail reads neither the site\'s counts nor a hunt\'s numbers, the two a state for Admin\'s rows would need; Settings reads the counts once, for its row', async () => {
  const { env, between } = seeded();
  const ran = { site: 0, numbers: 0 };
  between((sql) => {
    if (/FROM people WHERE removed_at IS NULL/.test(sql)) ran.site++;   // admin.ts siteCounts
    if (/price_per_km, budget_share, alert_floor FROM hunts WHERE id/.test(sql)) ran.numbers++;   // numbers.ts huntNumbers
    return false;
  }, async () => {});
  for (const path of ['/', '/health', '/same/answers', '/judges', '/guidance']) {
    await look(env, path);
    assert.deepEqual(ran, { site: 0, numbers: 0 }, path);
  }
  await look(env, '/settings');
  assert.deepEqual(ran, { site: 1, numbers: 0 }, 'Settings: House hunts and people\'s row');
});

test('Today keeps Same home? and the sources\' Details for the owner while it shows Mom & Dad\'s homes: nothing urgent waits only in Admin', async () => {
  const { env } = seeded();
  const theirs = await (await look(env, `/?c=${MOMS}`)).text();
  assert.match(theirs, new RegExp(`<main class="main" data-hunt="${MOMS}"`), 'Today shows their homes');
  assert.match(theirs, /<a class="task same" href="\/same">/, 'the pairs that wait');
  assert.match(theirs, /<a class="hit" href="\/health">Details<\/a>/, 'the source that is not fine');
});
