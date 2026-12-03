// Joins, Health and the search's line, per hunt. A join writes
// down, moves and gives back every hunt's push and verdict, and no statement of it names a hunt.
// Health is the owner's, and counts what each run judged in each hunt. The search's line says what
// the newest run that collected said of the page's own hunt.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, ntfyInbox, post, seedHunt, seedPerson, session, T0, testDb } from './lib/testdb.ts';
import { OWNER, OWNER_HUNT } from './people.ts';
import { separateAd } from './same.ts';
import { scopeUsed } from './store.ts';

ntfyInbox();
const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

const rows = (raw: DatabaseSync, sql: string) => raw.prepare(sql).all().map((r) => ({ ...(r as object) }));
const run = (n: number) => ({ id: `r_${n}`, kind: 'normal', started: T0 + n * HOUR, finished: T0 + n * HOUR + 60_000 });
const home = (id: string, lat: number) => ({ id, postcode: '2801', street: 'Voorbeeldsesteenweg', number: null, box: null, lat, lon: 4.4487,
  type: 'apartment', bedrooms: 2, living_m2: 98, price: 463000, status: 'for_sale' });
const ad = (key: string, property_id: string) => {
  const [source, source_id] = key.split(':') as [string, string];
  return { key, property_id, source, source_id, url: `https://www.${source}.test/${source_id}`, data: {}, hash: `h-${key}`, row_hash: 'r',
    price: 463000, status: 'for_sale', missed_runs: 0, gone: false };
};
const look = async (env: Env, path: string, person = OWNER) => browse(env, path, { headers: { cookie: await session(env, person) } });
/** A response as it reads, without what changes at every draw: the script's nonce. */
const asRead = async (res: Response) => ({ status: res.status, body: (await res.text()).replace(/nonce="[^"]*"/g, '') });

/** A push already sent, so that nothing of it is due while a test runs. */
function pushed(raw: DatabaseSync, hunt: string, key: string, title: string): void {
  raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES (?, 'opportunity', ?, ?, ?, ?, '', ?)`)
    .run(hunt, key, T0, T0, title, `/p/${key}`);
}
/** A verdict of a hunt's judge, of run r_1. */
function judged(raw: DatabaseSync, hunt: string, property: string, stage: string, at: number, current: 0 | 1, runId = 'r_1'): void {
  raw.prepare(`INSERT INTO verdicts (id, hunt_id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models, current)
               VALUES (?, ?, ?, ?, ?, ?, 'maybe', 50, 'seeded', ?, 'jv', 'test', ?)`)
    .run(`${property}:${runId}:${stage}:${hunt}`, hunt, property, runId, at, stage, INPUT.hash, current);
}

/** Two homes with an ad each, p_a and p_b, in a database where Mom has a hunt of her own. Both
 *  hunts have verdicts on p_a, and the owner's is not the latest of its kind. `pushes` lays what each
 *  hunt was told. */
async function twoHomes(pushes: (raw: DatabaseSync) => void): Promise<Made> {
  const made = testDb();
  const { env, raw } = made;
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  const res = await post(env, '/api/ingest', { run: run(1), properties: [home('p_a', 50.9966), home('p_b', 50.99661)], listings: [ad('site-a:a', 'p_a'), ad('site-e:b', 'p_b')] });
  assert.equal(res.status, 200, await res.clone().text());
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, ?)`).run(INPUT.hash, INPUT.json, T0);
  judged(raw, OWNER_HUNT, 'p_a', 'screen', T0 + 1, 0);
  judged(raw, OWNER_HUNT, 'p_a', 'assess', T0 + 1, 1);
  judged(raw, MOMS, 'p_a', 'assess', T0 + 1, 0);
  judged(raw, MOMS, 'p_a', 'final', T0 + 1, 1);
  pushes(raw);
  return made;
}
const joinAintoB = async (env: Env) => {
  const res = await post(env, '/api/ingest', { run: run(2), merges: [{ from: 'p_a', into: 'p_b', rule: 'place and facts' }] });
  assert.equal(res.status, 200, await res.clone().text());
};
/** He says the ad of p_a is not p_b's: the join is taken apart, by his click. */
const takeApart = async (env: Env) => { await separateAd(env, 'p_b', 'site-a:a', T0 + 3 * HOUR, { shown: ['site-a:a', 'site-e:b'] }); };
const PUSHES = `SELECT hunt_id, key, title FROM pushes WHERE kind = 'opportunity' ORDER BY hunt_id, key, title`;
const CURRENT = `SELECT hunt_id, stage FROM verdicts WHERE property_id = 'p_a' AND current = 1 ORDER BY hunt_id`;

test('a join moves every hunt\'s push, and writes each down by hunt', async () => {
  // Both hunts were told about p_a; Mom's hunt was also told about p_b, so hers on p_a goes.
  const { env, raw } = await twoHomes((raw) => { pushed(raw, OWNER_HUNT, 'p_a', 'His on a'); pushed(raw, MOMS, 'p_a', 'Hers on a'); pushed(raw, MOMS, 'p_b', 'Hers on b'); });
  await joinAintoB(env);
  assert.deepEqual(rows(raw, PUSHES), [
    { hunt_id: MOMS, key: 'p_b', title: 'Hers on b' },
    { hunt_id: OWNER_HUNT, key: 'p_b', title: 'His on a' },
  ], 'his moved to the home that stays; hers there stands, and hers on p_a is dropped');
  const carried = JSON.parse(String(rows(raw, `SELECT carried FROM joins`)[0]!['carried' as never])) as { push: unknown };
  const was = (key: string, title: string) => ({ at: T0, sent_at: T0, sending_until: null, title, message: '', click: `/p/${key}`, line: null, held_below: null });
  assert.deepEqual(carried.push, {
    from: { [OWNER_HUNT]: was('p_a', 'His on a'), [MOMS]: was('p_a', 'Hers on a') },
    kept: { [MOMS]: was('p_b', 'Hers on b') },
  });
  assert.deepEqual(rows(raw, `SELECT COUNT(*) AS n FROM verdicts WHERE property_id = 'p_a' AND current = 1`), [{ n: 0 }], 'no hunt\'s verdict on p_a stands');
});

test('taking a join apart restores every hunt\'s verdict, and gives back every hunt\'s push', async () => {
  const { env, raw } = await twoHomes((raw) => { pushed(raw, OWNER_HUNT, 'p_a', 'His on a'); pushed(raw, MOMS, 'p_a', 'Hers on a'); pushed(raw, MOMS, 'p_b', 'Hers on b'); });
  const before = rows(raw, CURRENT);
  await joinAintoB(env);
  await takeApart(env);
  assert.deepEqual(rows(raw, `SELECT merged_into FROM properties WHERE id = 'p_a'`), [{ merged_into: null }], 'p_a is a home of its own again');
  assert.deepEqual(rows(raw, CURRENT), [{ hunt_id: MOMS, stage: 'final' }, { hunt_id: OWNER_HUNT, stage: 'assess' }], 'each hunt\'s latest, by time then stage');
  assert.deepEqual(rows(raw, CURRENT), before);
  assert.deepEqual(rows(raw, PUSHES), [
    { hunt_id: MOMS, key: 'p_a', title: 'Hers on a' },
    { hunt_id: MOMS, key: 'p_b', title: 'Hers on b' },
    { hunt_id: OWNER_HUNT, key: 'p_a', title: 'His on a' },
  ], 'his moved back, hers written again, and hers on p_b where it was');
});

test('a home taken apart that had no push gets a mark in the hunt of whoever took it apart, and no other', async () => {
  const { env, raw } = await twoHomes(() => {});
  await joinAintoB(env);
  await takeApart(env);
  assert.deepEqual(rows(raw, `SELECT hunt_id, key, title, sent_at IS NOT NULL AS sent FROM pushes WHERE kind = 'opportunity'`),
    [{ hunt_id: OWNER_HUNT, key: 'p_a', title: 'Taken apart by you', sent: 1 }], 'his click, in his hunt: not news to push to him');
});

test('a join written down before there were several hunts gives the owner\'s push back: it held his hunt\'s alone', async () => {
  const { env, raw } = await twoHomes((raw) => pushed(raw, OWNER_HUNT, 'p_a', 'His on a'));
  await joinAintoB(env);
  // How it was written down then: the push itself, of the owner's hunt, or null.
  const c = JSON.parse(String(rows(raw, `SELECT carried FROM joins`)[0]!['carried' as never])) as { push: { from: Record<string, unknown> } };
  c.push = { from: c.push.from[OWNER_HUNT], kept: null } as never;
  const never = String(rows(raw, `SELECT sql FROM sqlite_master WHERE name = 'joins_never_changed'`)[0]!['sql' as never]);
  raw.exec(`DROP TRIGGER joins_never_changed`);   // a join is never changed: but for this one, written as it was then
  raw.prepare(`UPDATE joins SET carried = ?`).run(JSON.stringify(c));
  raw.exec(never);
  await takeApart(env);
  assert.deepEqual(rows(raw, PUSHES), [{ hunt_id: OWNER_HUNT, key: 'p_a', title: 'His on a' }], 'moved back to the home it was on');
});

test('Health is the owner\'s: anyone else finds no such page, and no link to it', async () => {
  const { env, raw } = testDb();
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  // Site A failed two runs running, and the page it could not read was kept.
  for (const n of [1, 2]) {
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(`r_${n}`, Date.now() - (3 - n) * 5 * HOUR, Date.now() - (3 - n) * 5 * HOUR + 60_000);
    raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome) VALUES (?, 'site-a', 3, 0, 1, 0, 'error')`).run(`r_${n}`);
  }
  raw.prepare(`INSERT INTO failed_pages (run_id, source, url, outcome, detail, body, at) VALUES ('r_2', 'site-a', 'https://x/1', 'error', '', 'aGVsbG8=', ?)`).run(Date.now());
  const nothing = await asRead(await look(env, '/no-such-page', MOM));
  assert.equal(nothing.status, 404);
  assert.deepEqual(await asRead(await look(env, '/health', MOM)), nothing, 'Health');
  assert.deepEqual(await asRead(await look(env, '/health/page/r_2/site-a', MOM)), nothing, 'the page a parser could not read');
  assert.equal((await look(env, '/health')).status, 200);
  assert.equal((await look(env, '/health/page/r_2/site-a')).status, 200);
  for (const path of ['/settings', '/']) {
    const hers = await look(env, path, MOM);
    assert.equal(hers.status, 200);
    assert.ok(!(await hers.text()).includes('href="/health"'), `${path} links her to Health`);
    assert.ok((await (await look(env, path)).text()).includes('href="/health"'), `${path} links him to Health`);
  }
  assert.ok((await (await look(env, '/')).text()).includes('<a class="hit" href="/health">Details</a>'), 'his Today says where to look');
});

test('Health counts what each run judged, per hunt, when more than one hunt judged', async () => {
  const { env, raw } = testDb();
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[OWNER, false, 1]] });
  raw.prepare(`INSERT INTO inputs (hash, json, at) VALUES (?, ?, ?)`).run(INPUT.hash, INPUT.json, T0);
  for (const id of ['p_1', 'p_2', 'p_3']) raw.prepare(`INSERT INTO properties (id, postcode, price, status, first_seen, last_seen) VALUES (?, '2800', 400000, 'for_sale', ?, ?)`).run(id, T0, T0);
  // Two runs that only judged: the first in both hunts, the second in his alone.
  for (const [n, at] of [[1, Date.now() - 2 * HOUR], [2, Date.now() - HOUR]] as const) {
    raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(`r_${n}`, at, at + 60_000);
  }
  judged(raw, OWNER_HUNT, 'p_1', 'screen', T0, 0);
  judged(raw, OWNER_HUNT, 'p_1', 'assess', T0, 1);
  judged(raw, OWNER_HUNT, 'p_2', 'assess', T0, 1);
  judged(raw, MOMS, 'p_3', 'assess', T0, 1);
  judged(raw, OWNER_HUNT, 'p_3', 'assess', T0 + 1, 1, 'r_2');
  const html = await (await look(env, '/health')).text();
  assert.ok(html.includes('Read no source; judged 3 homes (Lena&amp;Tom 2, Mom &amp; Dad 1).'), 'a home judged twice in a hunt counts once there');
  assert.ok(html.includes('Read no source; judged 1 home.'), 'one hunt judged: no names');
});

const SEARCH = JSON.stringify({ types: ['house'], postcodes: ['2800'], price_min: null, price_max: null, bedrooms_min: null });

/** A run of `id` that ended at `at`: one that collected reported on a source; it said the hunts' search versions it used. */
function ran(raw: DatabaseSync, id: string, at: number, collected: boolean, said: Array<[hunt: string, version: number]>): void {
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES (?, 'normal', ?, ?, 'done')`).run(id, at - 60_000, at);
  if (collected) raw.prepare(`INSERT INTO source_health (run_id, source, requests, results, parse_failures, blocks, outcome) VALUES (?, 'site-a', 3, 9, 0, 0, 'ok')`).run(id);
  for (const [hunt, version] of said) raw.prepare(`INSERT INTO run_hunts (run_id, hunt_id, scope_version) VALUES (?, ?, ?)`).run(id, hunt, version);
}

const IN_USE = /In use: the portals were last searched with it on/;
const NOT_YET = /Not used yet: the runs still search as they were set up\./;
/** Mom & Dad's hunt, with version 3 of its search, and the owner's with version 7. */
function twoSearches() {
  const made = testDb();
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  made.raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES (3, 1, 'him', ?, ?, ?)`).run(SEARCH, MOMS, MOM);
  made.raw.prepare(`INSERT INTO scopes (version, at, author, json, hunt_id, person_id) VALUES (7, 2, 'him', ?, ?, ?)`).run(SEARCH, OWNER_HUNT, OWNER);
  return made;
}

test('the search\'s line reads the page hunt\'s version, from the newest run that collected with it', async () => {
  const { env, raw } = twoSearches();
  const at = Date.UTC(2026, 11, 3, 12);
  ran(raw, 'r_x', at, true, [[MOMS, 3], [OWNER_HUNT, 7]]);
  assert.deepEqual(await scopeUsed(env, MOMS), { version: 3, at });
  assert.deepEqual(await scopeUsed(env, OWNER_HUNT), { version: 7, at });
  assert.match(await (await look(env, '/search', MOM)).text(), IN_USE, 'her page: version 3, hers');
  assert.match(await (await look(env, '/search')).text(), IN_USE, 'his page: version 7, his');
  // A newer run only judged, and said hers: it collected nothing.
  ran(raw, 'r_z', at + 2 * HOUR, false, [[MOMS, 3]]);
  assert.deepEqual(await scopeUsed(env, MOMS), { version: 3, at });
});

test('a catch-up leaves every hunt\'s search line', async () => {
  // A catch-up --collect for one hunt reads that hunt's search alone; the others' lines stand.
  const { env, raw } = twoSearches();
  const at = Date.UTC(2026, 11, 3, 12);
  ran(raw, 'r_x', at, true, [[MOMS, 3], [OWNER_HUNT, 7]]);
  ran(raw, 'r_y', at + HOUR, true, [[OWNER_HUNT, 7]]);
  assert.deepEqual(await scopeUsed(env, MOMS), { version: 3, at }, 'r_x\'s: the newest run that collected with her search');
  assert.deepEqual(await scopeUsed(env, OWNER_HUNT), { version: 7, at: at + HOUR });
  assert.match(await (await look(env, '/search', MOM)).text(), IN_USE);
  assert.match(await (await look(env, '/settings', MOM)).text(), IN_USE, 'Settings says it too');
  // The limit: twenty runs that collected after it without her search, and hers is not used yet.
  for (let k = 2; k <= 19; k++) ran(raw, `r_y${k}`, at + k * HOUR, true, [[OWNER_HUNT, 7]]);
  assert.deepEqual(await scopeUsed(env, MOMS), { version: 3, at }, 'r_x is the twentieth run back that collected');
  ran(raw, 'r_y20', at + 20 * HOUR, true, [[OWNER_HUNT, 7]]);
  assert.equal(await scopeUsed(env, MOMS), null);
  assert.match(await (await look(env, '/search', MOM)).text(), NOT_YET);
});

test('a hunt with no search reads nothing', async () => {
  // Its line asks no run at all: null, even where a run's row would name a version of it (as none can).
  const { env, raw } = testDb();
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1]] });
  ran(raw, 'r_x', Date.UTC(2026, 11, 3, 12), true, [[MOMS, 1]]);
  assert.equal(await scopeUsed(env, MOMS), null);
  assert.match(await (await look(env, '/search', MOM)).text(), NOT_YET);
});

