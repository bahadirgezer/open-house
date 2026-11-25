// What he has read, as a mail app marks it with a dot, pinned. What is news and what is not,
// on a home he knew and on one he did not; what reads a home (an open, anything he does on it);
// his Mark as read, Mark as unread and Mark all read; a merge; what the database refuses and
// what moves the counter Unread is kept under; and the pages: his opens, the dot, the reason,
// the counts, each mark answered in place.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, session, testDb } from '../lib/testdb.ts';
import { checked, keptOnToday, markAllRead, markHome, STAYS, unreadMarks, unreadOf, type Marks } from '../store.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';

/** The owner, in the owner's hunt: whose reads these are. */
const OWNERS = { person: OWNER, hunt: OWNER_HUNT };

const NOW = Date.now();
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
type Env = Parameters<typeof browse>[0];

function home(raw: DatabaseSync, id: string, o: { tier?: string; seen?: number } = {}) {
  const seen = o.seen ?? NOW - 10 * DAY;
  raw.prepare(`INSERT OR IGNORE INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT OR IGNORE INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES (?, '2800', 'Teststraat', ?, 'apartment', 2, 400000, 95, 'for_sale', ?, ?)`).run(id, id.slice(2), seen, seen);
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen) VALUES (?, ?, 'site-a', ?, ?, '{"photos":[]}', 'h', 'r', 400000, ?, ?)`)
    .run(`site-a:${id}`, id, id, `https://x/${id}`, seen, seen);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES (?, ?, 'r_0', ?, 'final', ?, 70, ?, ?, 'jv', 't')`).run(`${id}:r_0:final`, id, seen, o.tier ?? 'opportunity', `why ${id}`, INPUT.hash);
}
const opened = (raw: DatabaseSync, id: string, at: number, screen = 'page') =>
  raw.prepare(`INSERT INTO opens (at, property_id, screen) VALUES (?, ?, ?)`).run(at, id, screen);
const event = (raw: DatabaseSync, id: string, at: number, kind: string, old: string | null = null, nu: string | null = null) =>
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES (?, '', ?, ?, ?, ?, ?)`).run(id, at, kind, old, nu, at);
const pushed = (raw: DatabaseSync, id: string, at: number, click: string | null = `https://house.test/p/${id}?via=push`) =>
  raw.prepare(`INSERT INTO pushes (kind, key, at, sent_at, title, message, click) VALUES ('opportunity', ?, ?, ?, 'Opportunity', 'pushed', ?)`).run(id, at, at, click);
const answered = (raw: DatabaseSync, id: string, at: number) =>
  raw.prepare(`INSERT INTO reactions (property_id, at, thumb) VALUES (?, ?, 1)`).run(id, at);
/** The owner's own counter in his hunt, his opens and actions there. */
const reader = (raw: DatabaseSync) => Number((raw.prepare(`SELECT unread FROM reader_versions WHERE hunt_id = ? AND person_id = ?`).get(OWNER_HUNT, OWNER) as { unread: number } | undefined)?.unread ?? 0);
/** The counters the owner's Unread is kept under that the database moves itself: his own, and his hunt's pushes. */
const counter = (raw: DatabaseSync) => reader(raw) + Number((raw.prepare(`SELECT pushed FROM hunt_versions WHERE hunt_id = ?`).get(OWNER_HUNT) as { pushed: number }).pushed);
/** And news on a home, which is every hunt's. */
const news = (raw: DatabaseSync) => Number((raw.prepare(`SELECT news FROM data_version WHERE one = 1`).get() as { news: number }).news);
/** What he has read, worked out anew: a write made by hand here moves no counter of the two the
 *  app moves itself (a merge, an answer). */
async function marksNow(env: Env, raw: DatabaseSync, now = NOW): Promise<Marks> {
  raw.exec(`UPDATE data_version SET data = data + 1 WHERE one = 1`);
  return unreadMarks(env, OWNERS, now);
}
/** The homes unread at `now`, each with what its row says. */
const unread = async (env: Env, raw: DatabaseSync, now = NOW) =>
  unreadOf(await marksNow(env, raw, now), now).map((u) => [u.id, u.what]);

// ---------------------------------------------------------------- what is news

test('on a home he knew: a price down, under option, for sale again, sold, an ad gone, back on the market are each news', async () => {
  const cases: Array<[string, string | null, string | null, string]> = [
    ['price', '420000', '400000', 'Price down € 20.000'], ['status', 'for_sale', 'under_option', 'Under option'],
    ['status', 'under_option', 'for_sale', 'For sale again'], ['status', 'for_sale', 'sold', 'Sold'],
    ['gone', null, null, 'Sold or withdrawn'], ['relisted', null, null, 'Back on the market'],
  ];
  for (const [kind, old, nu, words] of cases) {
    const { env, raw } = testDb();
    home(raw, 'p_a');
    opened(raw, 'p_a', NOW - 3 * H);
    event(raw, 'p_a', NOW - H, kind, old, nu);
    assert.deepEqual(await unread(env, raw), [['p_a', kind]], `${kind} ${nu ?? ''}`);
    const page = await (await browse(env, '/', { headers: { cookie: await session(env) } })).text();
    assert.ok(page.includes(`id="ur-p_a" data-part data-home="p_a">${words}</b>`), `${kind} ${nu ?? ''}: its row says ${words}`);
  }
});

test('an ad back on a home he knew: the home is back only when none of its other ads was offered in between', async () => {
  for (const [left, what, words] of [[false, 'ad_back', 'One of its ads is back'], [true, 'relisted', 'Back on the market']] as const) {
    const { env, raw } = testDb();
    home(raw, 'p_a');
    raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
                 SELECT 'site-b:b', 'p_a', 'site-b', 'b', 'https://x/b', data, hash, row_hash, price, first_seen, last_seen FROM listings WHERE key = 'site-a:p_a'`).run();
    opened(raw, 'p_a', NOW - H);
    const of = (key: string, at: number, kind: string) =>
      raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, ingested_at) VALUES ('p_a', ?, ?, ?, ?)`).run(key, at, kind, at + 1000);
    of('site-a:p_a', NOW - 3 * H, 'gone');
    if (left) of('site-b:b', NOW - 2 * H, 'gone');
    of('site-a:p_a', NOW - 30 * MIN, 'relisted');
    assert.deepEqual(await unread(env, raw), [['p_a', what]]);
    const page = await (await browse(env, '/', { headers: { cookie: await session(env) } })).text();
    assert.ok(page.includes(`id="ur-p_a" data-part data-home="p_a">${words}</b>`), words);
  }
});

/** What Unread says of p_a, a home of two ads he opened an hour ago, after these events of its ads: an ad, when, what, from and to; `second`, the status B has now. */
async function saidOfTwo(rows: Array<[string, number, string, (string | null)?, (string | null)?]>, second = 'for_sale'): Promise<[string, string]> {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  raw.prepare(`INSERT INTO listings (key, property_id, source, source_id, url, data, hash, row_hash, price, first_seen, last_seen)
               SELECT 'site-b:b', 'p_a', 'site-b', 'b', 'https://x/b', data, hash, row_hash, price, first_seen, last_seen FROM listings WHERE key = 'site-a:p_a'`).run();
  raw.prepare(`UPDATE listings SET status = CASE key WHEN 'site-b:b' THEN ? ELSE 'for_sale' END`).run(second);
  opened(raw, 'p_a', NOW - H);
  for (const [key, at, kind, old, nu] of rows) {
    raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES ('p_a', ?, ?, ?, ?, ?, ?)`).run(key, at, kind, old ?? null, nu ?? null, at + 1000);
  }
  const what = await unread(env, raw);
  assert.deepEqual(what.map(([id]) => id), ['p_a']);
  const page = await (await browse(env, '/', { headers: { cookie: await session(env) } })).text();
  return [what[0]![1]!, /id="ur-p_a" data-part data-home="p_a">([^<]*)<\/b>/.exec(page)![1]!];
}
const A = 'site-a:p_a', B = 'site-b:b', BEFORE = NOW - 3 * H, RUN = NOW - 30 * MIN;

test('one ad gone or sold while another is still offered is news of the ad, and the home is gone only with its last', async () => {
  assert.deepEqual(await saidOfTwo([[A, RUN, 'gone']]), ['ad_gone', 'One of its ads is gone']);
  assert.deepEqual(await saidOfTwo([[A, RUN, 'status', 'for_sale', 'sold']]), ['ad_sold', 'One of its ads says sold']);
  assert.deepEqual(await saidOfTwo([[B, BEFORE, 'gone'], [A, RUN, 'gone']]), ['gone', 'Sold or withdrawn']);
  assert.deepEqual(await saidOfTwo([[A, RUN, 'gone'], [B, RUN, 'gone']]), ['gone', 'Sold or withdrawn'], 'both by one run');
  assert.deepEqual(await saidOfTwo([[B, BEFORE, 'gone'], [A, RUN, 'status', 'for_sale', 'sold']]), ['status', 'Sold']);
  assert.deepEqual(await saidOfTwo([[A, RUN, 'gone'], [B, RUN, 'new']]), ['ad_gone', 'One of its ads is gone'], 'the other was found by the same run');
  assert.deepEqual(await saidOfTwo([[A, RUN, 'gone'], [B, RUN + MIN, 'new']]), ['gone', 'Sold or withdrawn'], 'the other was found later');
});

test('for sale again is said of the home only where no other ad holds it under option, and it was not for sale all along', async () => {
  const [option, back]: Array<[string, string]> = [['for_sale', 'under_option'], ['under_option', 'for_sale']];
  const AD = ['ad_for_sale', 'One of its ads is for sale again'], HOME = ['status', 'For sale again'];
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', ...option], [A, RUN, 'status', ...back]]), HOME);
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', ...option], [B, BEFORE, 'status', ...option], [A, RUN, 'status', ...back]]), AD);
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', ...option], [B, BEFORE, 'status', ...option], [A, RUN, 'status', ...back], [B, RUN, 'status', ...back]]), HOME, 'both by one run');
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', ...option], [B, BEFORE, 'status', ...option], [B, RUN, 'gone'], [A, RUN, 'status', ...back]]), HOME, 'the one under option left');
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', ...option], [A, RUN, 'status', ...back], [B, RUN, 'status', ...option]]), ['ad_option', 'Still under option: another of its ads says so'], 'the home was under option before and is after');
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', 'for_sale', 'sold'], [A, RUN, 'status', 'sold', 'for_sale']]), AD, 'the other was for sale all along');
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', 'for_sale', 'sold'], [B, BEFORE, 'gone'], [A, RUN, 'status', 'sold', 'for_sale']]), HOME);
  // An ad found under option has no event that says so: its next change of status does (property.test.ts), or its row as it stands.
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'status', ...option], [B, BEFORE, 'new'], [A, RUN, 'status', ...back]], 'under_option'), AD);
});

test('of the news of one moment, a home’s row says what is true of the home after it, then what the buyer pays, then what one ad did', async () => {
  for (const [back, left] of [[A, B], [B, A]] as const) {      // stored in either order
    for (const flip of [false, true]) {
      const both: Array<[string, number, string]> = [[back, RUN, 'relisted'], [left, RUN, 'gone']];
      assert.deepEqual(await saidOfTwo([[back, BEFORE, 'gone'], ...(flip ? both.reverse() : both)]), ['ad_back', 'One of its ads is back'], 'the home was offered all along');
    }
  }
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'gone'], [A, RUN, 'relisted'], [B, RUN, 'status', 'for_sale', 'sold']]), ['ad_sold', 'One of its ads says sold'], 'that it may be sold is said before that an ad is back');
  assert.deepEqual(await saidOfTwo([[A, RUN, 'status', 'for_sale', 'sold'], [B, RUN, 'price', '400000', '380000']]), ['ad_sold', 'One of its ads says sold'], 'and before a price');
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'gone'], [A, RUN, 'relisted'], [B, RUN, 'price', '400000', '380000']]), ['price', 'Price down € 20.000']);
  assert.deepEqual(await saidOfTwo([[A, RUN, 'gone'], [B, RUN, 'price', '400000', '380000']]), ['price', 'Price down € 20.000']);
  assert.deepEqual(await saidOfTwo([[A, RUN, 'gone'], [B, RUN, 'status', 'for_sale', 'under_option']]), ['status', 'Under option']);
  assert.deepEqual(await saidOfTwo([[A, BEFORE, 'gone'], [B, BEFORE, 'gone'], [A, RUN, 'relisted'], [A, RUN, 'price', '420000', '400000']]), ['relisted', 'Back on the market']);
  assert.deepEqual(await saidOfTwo([[B, BEFORE, 'gone'], [A, RUN, 'price', '420000', '400000'], [A, RUN, 'gone']]), ['gone', 'Sold or withdrawn']);
});

test('not news: a new ad, its text or photos changed, a price up, a new score; nor anything on a home he never opened or touched', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  home(raw, 'p_b');
  opened(raw, 'p_a', NOW - 5 * H);
  event(raw, 'p_a', NOW - 4 * H, 'description', 'old words', 'new words');
  event(raw, 'p_a', NOW - 3 * H, 'photos', '3', '4');
  event(raw, 'p_a', NOW - 2 * H, 'price', '400000', '420000');
  event(raw, 'p_a', NOW - 2 * H + 1, 'price', '400000', '');
  raw.exec(`UPDATE verdicts SET current = 0 WHERE property_id = 'p_a'`);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES ('p_a:r_0:again', 'p_a', 'r_0', ?, 'final', 'opportunity', 91, 'better', ?, 'jv2', 't')`).run(NOW - H, INPUT.hash);
  // p_b: he never had it open, nor did anything on it. Its news is no news to him.
  event(raw, 'p_b', NOW - 4 * H, 'new', null, '400000');
  event(raw, 'p_b', NOW - 3 * H, 'price', '420000', '400000');
  event(raw, 'p_b', NOW - 2 * H, 'status', 'for_sale', 'under_option');
  event(raw, 'p_b', NOW - H, 'gone');
  assert.deepEqual(await unread(env, raw), []);
});

test('a home he knew is one he opened, or did anything on, before the news came; opening it after reads it', async () => {
  const { env, raw } = testDb();
  for (const id of ['p_open', 'p_acted', 'p_later']) home(raw, id);
  opened(raw, 'p_open', NOW - 3 * H);
  await markHome(env, OWNERS, 'p_acted', 'read', NOW - 3 * H);
  opened(raw, 'p_later', NOW - 30 * MIN);       // opened after the news, the first time: not known when it came
  for (const id of ['p_open', 'p_acted', 'p_later']) event(raw, id, NOW - H, 'price', '420000', '400000');
  assert.deepEqual((await unread(env, raw)).map(([id]) => id).sort(), ['p_acted', 'p_open']);
  opened(raw, 'p_open', NOW - 10 * MIN);
  await markHome(env, OWNERS, 'p_acted', 'read', NOW - 5 * MIN, '/');
  assert.deepEqual(await unread(env, raw), [], 'his open reads it, and so does anything he does on it');
});

// ---------------------------------------------------------------- an opportunity

test('an opportunity is news from its push, while he has not answered it, and whether or not he knew the home', async () => {
  const { env, raw } = testDb();
  for (const id of ['p_new', 'p_yes_before', 'p_yes_after', 'p_calibrating', 'p_old']) home(raw, id);
  pushed(raw, 'p_new', NOW - 2 * H);
  answered(raw, 'p_yes_before', NOW - 3 * H); pushed(raw, 'p_yes_before', NOW - 2 * H);
  pushed(raw, 'p_yes_after', NOW - 2 * H); answered(raw, 'p_yes_after', NOW - H);
  pushed(raw, 'p_calibrating', NOW - 2 * H, null);   // seen while he taught it his taste: no push to him
  pushed(raw, 'p_old', NOW - 31 * DAY);              // longer ago than news is told
  assert.deepEqual(await unread(env, raw), [['p_new', 'opportunity']]);
  const m = await marksNow(env, raw);
  assert.equal(m.latest, NOW - 2 * H, 'the newest news, what "All read" says it came at');
  // He took his answer back on the home he said yes to after its push: the Undo is something he
  // did on it, so the home stays read.
  raw.prepare(`UPDATE reactions SET undone_at = ? WHERE property_id = 'p_yes_after'`).run(NOW - 30 * MIN);
  raw.prepare(`INSERT INTO actions (at, kind, property_id, data, asked, screen) VALUES (?, 'undo', 'p_yes_after', '{"reaction_at":1,"how":"undo","restores":null}', 2, '/')`).run(NOW - 30 * MIN);
  assert.deepEqual(await unread(env, raw), [['p_new', 'opportunity']]);
});

test('the line: nothing stored before the last look of the New of before is unread, nor before his Mark all read reads up to', async () => {
  const { env, raw } = testDb();
  for (const id of ['p_a', 'p_b', 'p_c']) home(raw, id);
  raw.prepare(`INSERT INTO settings (key, value) VALUES ('looked_at', ?)`).run(String(NOW - 5 * H));
  pushed(raw, 'p_a', NOW - 6 * H);
  pushed(raw, 'p_b', NOW - 4 * H);
  pushed(raw, 'p_c', NOW - H);
  assert.deepEqual((await unread(env, raw)).map(([id]) => id), ['p_c', 'p_b'], 'newest first');
  // Mark all read, tapped on a page drawn two hours ago: what came since stays unread.
  await markAllRead(env, OWNERS, NOW - 2 * H, NOW - 10 * MIN, '/');
  assert.deepEqual((await unread(env, raw)).map(([id]) => id), ['p_c']);
  assert.deepEqual(JSON.parse(String((raw.prepare(`SELECT data FROM actions WHERE kind = 'read_all'`).get() as { data: string }).data)), { through: NOW - 2 * H });
});

// ---------------------------------------------------------------- his marks

test('Mark as unread makes a read home unread again, after Mark all read too; its row says the news it had since the line, or that he marked it', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b'); home(raw, 'p_c');
  opened(raw, 'p_a', NOW - 5 * H); opened(raw, 'p_c', NOW - 5 * H);
  event(raw, 'p_a', NOW - 4 * H, 'price', '420000', '400000');
  opened(raw, 'p_a', NOW - 3 * H);                  // read
  opened(raw, 'p_b', NOW - 3 * H);                  // no news at all
  await markAllRead(env, OWNERS, NOW - 2 * H, NOW - 2 * H, '/');
  event(raw, 'p_c', NOW - 90 * MIN, 'status', 'for_sale', 'under_option');
  opened(raw, 'p_c', NOW - 80 * MIN);               // read
  assert.deepEqual(await unread(env, raw), []);
  assert.ok(await markHome(env, OWNERS, 'p_a', 'unread', NOW - H, '/p/p_a'));
  assert.ok(await markHome(env, OWNERS, 'p_b', 'unread', NOW - H + 1, '/p/p_b'));
  assert.ok(await markHome(env, OWNERS, 'p_c', 'unread', NOW - H + 2, '/p/p_c'));
  assert.deepEqual(await unread(env, raw), [['p_c', 'status'], ['p_b', 'unread'], ['p_a', 'unread']],
    'the news since the line it had; his mark when it had none, its price down being before the line');
  await markHome(env, OWNERS, 'p_a', 'read', NOW - 30 * MIN);
  assert.deepEqual(await unread(env, raw), [['p_c', 'status'], ['p_b', 'unread']], 'Mark as read reads it');
  opened(raw, 'p_b', NOW - 20 * MIN);
  assert.deepEqual(await unread(env, raw), [['p_c', 'status']], 'and so does his open');
  assert.deepEqual(raw.prepare(`SELECT kind, data FROM actions ORDER BY id`).all().map((r: any) => [r.kind, r.data]),
    [['read_all', `{"through":${NOW - 2 * H}}`], ['unread', '{}'], ['unread', '{}'], ['unread', '{}'], ['read', '{}']], 'his marks are actions, never changed');
});

test('the three new kinds of his actions, and what each may carry', () => {
  assert.deepEqual(checked('read', {}), {});
  assert.deepEqual(checked('unread', {}), {});
  assert.deepEqual(checked('read_all', { through: NOW }), { through: NOW });
  assert.throws(() => checked('read', { through: NOW }), /read: "through" is not part of it/);
  assert.throws(() => checked('read_all', {}), /read_all: "through" may not be undefined/);
  assert.throws(() => checked('read_all', { through: -1 }), /may not be -1/);
});

// ---------------------------------------------------------------- a merge

test('a home merged into another is that home: its news, his opens and his actions count for the home it became', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b'); home(raw, 'p_c'); home(raw, 'p_d');
  opened(raw, 'p_b', NOW - 5 * H);                  // he knew p_b, which turns out to be p_a
  event(raw, 'p_a', NOW - 2 * H, 'status', 'for_sale', 'under_option');
  pushed(raw, 'p_d', NOW - 2 * H);                  // p_d, an opportunity, turns out to be p_c, which he opened since
  opened(raw, 'p_c', NOW - H);
  raw.exec(`UPDATE properties SET merged_into = 'p_a' WHERE id = 'p_b'; UPDATE properties SET merged_into = 'p_c' WHERE id = 'p_d'`);
  assert.deepEqual(await unread(env, raw), [['p_a', 'status']], 'known through p_b; p_d read through p_c');
  opened(raw, 'p_b', NOW - 10 * MIN);               // an open under the id he had: p_a's
  assert.deepEqual(await unread(env, raw), []);
  assert.equal(await markHome(env, OWNERS, 'p_b', 'unread', NOW), false, 'a mark on a home merged away is not written');
});

// ---------------------------------------------------------------- what the database keeps

test('an open is never changed, deleted or replaced', () => {
  const { raw } = testDb();
  home(raw, 'p_a');
  opened(raw, 'p_a', NOW - H);
  assert.throws(() => raw.exec(`UPDATE opens SET at = 1`), /an open is never changed/);
  assert.throws(() => raw.exec(`DELETE FROM opens`), /an open is never deleted/);
  assert.throws(() => raw.exec(`INSERT OR REPLACE INTO opens (id, at, property_id, screen) VALUES (1, 2, 'p_a', 'page')`), /an open is never replaced/);
  assert.throws(() => raw.exec(`INSERT INTO opens (at, property_id, screen) VALUES (2, 'p_a', 'list')`), /CHECK constraint failed/);
  assert.throws(() => raw.exec(`INSERT INTO opens (at, property_id, screen) VALUES (2, 'p_nowhere', 'page')`), /FOREIGN KEY constraint failed/);
});

test('the database moves the counter Unread is kept under with every write it reads, and with no other', () => {
  const { raw } = testDb();
  home(raw, 'p_a');
  const moves = (what: string, write: () => unknown, by = 1) => {
    const before = counter(raw) + news(raw);
    write();
    assert.equal(counter(raw) + news(raw) - before, by, what);
  };
  moves('an open', () => opened(raw, 'p_a', NOW - H));
  moves('an action', () => raw.prepare(`INSERT INTO actions (at, kind, property_id, data, asked) VALUES (?, 'read', 'p_a', '{}', 2)`).run(NOW));
  moves('an opportunity claimed', () => pushed(raw, 'p_a', NOW - H, null));
  moves('its link written', () => raw.exec(`UPDATE pushes SET click = '/p/p_a?via=push' WHERE kind = 'opportunity'`));
  moves('sent: not news', () => raw.exec(`UPDATE pushes SET sent_at = 5 WHERE kind = 'opportunity'`), 0);
  moves('another kind of push', () => raw.exec(`INSERT INTO pushes (kind, key, at, title, message) VALUES ('source', 'site-e', 1, 't', 'm')`), 0);
  moves('an opportunity dropped', () => raw.exec(`DELETE FROM pushes WHERE kind = 'opportunity'`));
  moves('a price', () => event(raw, 'p_a', NOW - H, 'price', '420000', '400000'));
  moves('a new ad', () => event(raw, 'p_a', NOW - 2 * H, 'new', null, '400000'), 0);
  moves('a text', () => event(raw, 'p_a', NOW - 3 * H, 'description', 'a', 'b'), 0);
  moves('a price moved to another home', () => raw.exec(`UPDATE events SET ingested_at = ingested_at + 1 WHERE kind = 'price'`));
  moves('a price deleted', () => raw.exec(`DELETE FROM events WHERE kind = 'price'`));
  moves('a text deleted', () => raw.exec(`DELETE FROM events WHERE kind = 'description'`), 0);
});

test('what he has read is kept, and worked out again after any write it reads; his open of a home is kept without', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b');
  pushed(raw, 'p_a', NOW - 2 * H); pushed(raw, 'p_b', NOW - H);
  const first = await unreadMarks(env, OWNERS, NOW);
  assert.deepEqual(unreadOf(first, NOW).map((u) => u.id), ['p_b', 'p_a']);
  // Kept for the owner in the owner's hunt (lib/cache.ts ofHunt).
  const kept = () => raw.prepare(`SELECT version, value FROM cached WHERE key = ?`).get(`h:${OWNER_HUNT}:unread:${OWNER}`) as { version: string; value: string };
  assert.match(kept().version, /^d\d+a\d+n\d+p\d+r\d+$/);
  // His open of p_b, asked with the read of what is kept: kept again under the counter it moved, his own.
  const u = counter(raw);
  const r = reader(raw);
  const after = await unreadMarks(env, OWNERS, NOW + MIN, { id: 'p_b', on: 'today', hunts: [OWNER_HUNT] });
  assert.deepEqual(unreadOf(after, NOW + MIN).map((x) => x.id), ['p_a']);
  assert.deepEqual(keptOnToday(after, NOW + MIN).map((x) => x.id), ['p_b'], 'read on Today: it keeps its place there');
  assert.equal(counter(raw), u + 1);
  assert.match(kept().version, new RegExp(`r${r + 1}$`), 'kept again as the open left it, not worked out anew');
  assert.deepEqual(raw.prepare(`SELECT property_id, screen FROM opens`).all().map((r: any) => [r.property_id, r.screen]), [['p_b', 'today']]);
  // A write it reads: worked out anew.
  event(raw, 'p_b', NOW + 2 * MIN, 'status', 'for_sale', 'under_option');
  const again = await unreadMarks(env, OWNERS, NOW + 3 * MIN);
  assert.deepEqual(unreadOf(again, NOW + 3 * MIN).map((x) => [x.id, x.what]), [['p_b', 'status'], ['p_a', 'opportunity']]);
  // Read on Today: kept in its place for a while, then not.
  await markHome(env, OWNERS, 'p_b', 'read', NOW + 4 * MIN, '/');
  assert.deepEqual(keptOnToday(await unreadMarks(env, OWNERS, NOW + 5 * MIN), NOW + 5 * MIN).map((x) => x.id), ['p_b']);
  assert.deepEqual(keptOnToday(await marksNow(env, raw, NOW + 4 * MIN + STAYS + 1), NOW + 4 * MIN + STAYS + 1), []);
});

// ---------------------------------------------------------------- the pages

const as = async (env: Env, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env), ...(init.headers ?? {}) } });
const html = async (env: Env, path: string, init: RequestInit = {}) => (await as(env, path, init)).text();
/** A tap of his, as his page's script sends it (x-live), or as a plain form without script. */
async function send(env: Env, path: string, fields: Record<string, string>, live = true) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return as(env, path, { method: 'POST', body, headers: { 'sec-fetch-site': 'same-origin', ...(live ? { 'x-live': '1' } : {}) } });
}
const opens = (raw: DatabaseSync) => raw.prepare(`SELECT property_id, screen FROM opens ORDER BY id`).all().map((r: any) => [r.property_id, r.screen]);
const DOT = '<i class="udot" role="img" aria-label="Unread"></i>';
const dotOf = (page: string, id: string) => new RegExp(`<span class="rm" id="rm-${id}" data-part data-home="${id}">([^]*?)</span>`).exec(page)?.[1];
const tabOf = (page: string) => /<b class="tbadge" id="tab-unread" data-part>(?:<span class="vh">, <\/span>(\d+|99\+)<span class="vh"> unread<\/span>)?<\/b>/.exec(page)?.[1] ?? (page.includes('id="tab-unread"') ? '' : null);

test('his opens: a home’s page, a push’s own link, a home opened over Today or All homes, the taste screen; not a HEAD, nor the home a desktop shows by itself', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b'); home(raw, 'p_c');
  await as(env, '/p/p_a', { method: 'HEAD' });
  await as(env, '/?p=p_b', { method: 'HEAD' });
  await html(env, '/');                              // the first home is shown beside the list on a desktop
  await html(env, '/all');
  assert.deepEqual(opens(raw), []);
  await html(env, '/p/p_a');
  await html(env, '/p/p_a?via=push');
  await html(env, '/?p=p_b');
  await html(env, '/?p=p_b', { headers: { 'x-live': '1' } });   // his page's script, opening it in place
  await html(env, '/all?p=p_c');
  const taste = await html(env, '/taste');
  const shown = /data-shows="(p_\w+)"/.exec(taste)![1]!;
  assert.deepEqual(opens(raw), [['p_a', 'page'], ['p_a', 'push'], ['p_b', 'today'], ['p_b', 'today'], ['p_c', 'all'], [shown, 'taste']]);
  // A push's own link to a home merged away since: the home it became, still from the push.
  raw.exec(`UPDATE properties SET merged_into = 'p_a' WHERE id = 'p_c'`);
  assert.equal((await as(env, '/p/p_c?via=push')).headers.get('location'), '/p/p_a?via=push');
});

test('the dot: on Today’s and All homes’ rows while a home is unread, and the count on Today’s tab on every page', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b');
  pushed(raw, 'p_a', NOW - H);
  for (const path of ['/', '/all', '/settings', '/p/p_b']) {
    const page = await html(env, path);
    assert.equal(tabOf(page), '1', `${path}: the tab says one unread`);
    assert.match(page, /<span>Today<\/span><b class="tbadge"/, `${path}: on Today’s tab`);
    if (path === '/' || path === '/all') {
      assert.equal(dotOf(page, 'p_a'), DOT, `${path}: p_a has its dot`);
      assert.equal(dotOf(page, 'p_b'), '', `${path}: p_b has none, its gutter kept`);
      assert.match(page, /<ol class="rows" data-read/);
    }
  }
  const all = await html(env, '/all');
  assert.ok(all.includes('id="ur-p_a" data-part data-home="p_a">New opportunity</b>'), 'its reason starts its facts on All homes too');
  assert.ok(!all.includes('id="unread-head"'), 'Unread and Mark all read are Today’s');
  opened(raw, 'p_a', NOW - 1);
  assert.equal(tabOf(await html(env, '/all')), '', 'read: no count');
});

test('a home read on Today keeps its place in Unread, without its dot, and the way back lands on its row', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b'); home(raw, 'p_c');
  pushed(raw, 'p_a', NOW - 2 * H); pushed(raw, 'p_b', NOW - H);
  const open = await html(env, '/?p=p_a', { headers: { 'x-live': '1' } });
  // The answer to his open in place: the home, and what it changed around it.
  assert.match(open, /<a class="back" href="\/#r-p_a">/, 'the way back to its row');
  assert.equal(dotOf(open, 'p_a'), '', 'its dot goes');
  assert.equal(tabOf(open), '1');
  assert.match(open, /<div class="sect" id="unread-head" data-part><h2>Unread<span class="cnt">1<\/span><\/h2>/);
  assert.match(open, /<p class="news u-opp">New opportunity, pushed (at \d\d:\d\d|yesterday)<\/p>/, 'the news it had, said once on its page');
  assert.match(open, /<span class="acts" id="rd-p_a" data-part data-home="p_a">[^]*?<button class="link hit">Mark as unread<\/button>/);
  // Today again, as the Back button or a reload draws it: p_a in its place, read.
  const today = await html(env, '/');
  const unreadList = today.split('id="unread-head"')[1]!.split('</ol>')[0]!;
  assert.deepEqual([...unreadList.matchAll(/id="r-(p_\w+)"/g)].map((m) => m[1]), ['p_b', 'p_a']);
  assert.equal(dotOf(today, 'p_a'), '');
  assert.equal(dotOf(today, 'p_b'), DOT);
  assert.match(unreadList, /<ol class="rows" data-read="unread">/, 'Unread’s list greys the reason of a row read');
  assert.match(today, /<h2>Unread<span class="cnt">1<\/span><\/h2>/);
  // Read on a page of its own, not on Today: it leaves Unread.
  await html(env, '/p/p_b');
  const later = (await html(env, '/')).split('id="unread-head"')[1]!.split('</ol>')[0]!;
  assert.deepEqual([...later.matchAll(/id="r-(p_\w+)"/g)].map((m) => m[1]), ['p_a']);
});

test('Mark as unread and Mark as read, on a home’s page: answered in place with its dot, its reason, its mark and the counts; kept once', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  opened(raw, 'p_a', NOW - H);
  const page = await html(env, '/p/p_a');
  assert.match(page, new RegExp(String.raw`<div class="hbar"><a class="back" href="/#r-p_a">[^]*?</a><button type="button" class="link share"[^>]*>[^]*?</button><span class="acts" id="rd-p_a" data-part data-home="p_a"><form method="post" action="/p/p_a/read" data-live><input type="hidden" name="to" value="unread"><input type="hidden" name="back" value="/p/p_a"><input type="hidden" name="home" value="p_a"><button class="link hit">Mark as unread</button><input type="hidden" name="hunt" value="${OWNER_HUNT}"></form></span></div>`));   // its hunt last
  const res = await send(env, '/p/p_a/read', { to: 'unread', back: '/?p=p_a', home: 'p_a', tap: 'tap-00000001' });
  assert.equal(res.status, 200);
  const parts = await res.text();
  assert.equal(tabOf(parts), '1');
  assert.match(parts, /<div class="sect" id="unread-head" data-part><h2>Unread<span class="cnt">1<\/span><\/h2><form method="post" action="\/read-all" data-live data-through>/);
  assert.equal(dotOf(parts, 'p_a'), DOT);
  assert.ok(parts.includes('<b class="ureason u-mark" id="ur-p_a" data-part data-home="p_a">Marked unread</b>'));
  assert.match(parts, /<span class="acts" id="rd-p_a"[^>]*><form[^>]*><input type="hidden" name="to" value="read"><input type="hidden" name="back" value="\/\?p=p_a">[^]*?Mark as read<\/button>/);
  assert.equal((await send(env, '/p/p_a/read', { to: 'unread', back: '/?p=p_a', home: 'p_a', tap: 'tap-00000001' })).status, 200, 'sent again');
  const back = await send(env, '/p/p_a/read', { to: 'read', back: '/p/p_a', home: 'p_a', tap: 'tap-00000002' });
  assert.equal(dotOf(await back.text(), 'p_a'), '');
  assert.deepEqual(raw.prepare(`SELECT kind, screen FROM actions ORDER BY id`).all().map((r: any) => [r.kind, r.screen]), [['unread', '/'], ['read', '/p/p_a']], 'each tap kept once');
  assert.equal((await send(env, '/p/p_a/read', { to: 'later', back: '/', home: 'p_a' })).status, 400);
});

test('without script: Mark as unread goes back to the list it came from, without the home, whose page would read it again', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a');
  const go = async (to: string, back: string) => (await send(env, '/p/p_a/read', { to, back, home: 'p_a' }, false)).headers.get('location');
  assert.equal(await go('unread', '/all?sort=best&p=p_a'), '/all?sort=best');
  assert.equal(await go('unread', '/?p=p_a'), '/');
  assert.equal(await go('unread', '/p/p_a'), '/');
  assert.equal(await go('read', '/all?sort=best&p=p_a'), '/all?sort=best&p=p_a');
  assert.equal(await go('unread', 'https://elsewhere.example/'), '/');
  assert.equal(raw.prepare(`SELECT COUNT(*) AS n FROM actions`).get()!.n, 5);
});

test('Mark all read reads what was stored up to the moment Today was drawn: what came since stays unread; answered in place, kept once', async () => {
  const { env, raw } = testDb();
  home(raw, 'p_a'); home(raw, 'p_b'); home(raw, 'p_c');
  pushed(raw, 'p_a', NOW - 2 * H); pushed(raw, 'p_b', NOW - H);
  const today = await html(env, '/');
  const through = Number(/<form method="post" action="\/read-all" data-live data-through><input type="hidden" name="through" value="(\d+)">/.exec(today)![1]);
  assert.equal(Number(/data-drawn="(\d+)"/.exec(today)![1]), through, 'the moment the list was drawn');
  pushed(raw, 'p_c', through + 1);                   // came while he read the page
  const res = await send(env, '/read-all', { through: String(through), back: '/', tap: 'tap-00000003' });
  assert.equal(res.status, 200);
  const parts = await res.text();
  assert.equal(dotOf(parts, 'p_a'), ''); assert.equal(dotOf(parts, 'p_b'), '');
  assert.equal(dotOf(parts, 'p_c'), DOT, 'news after the page was drawn stays unread');
  assert.equal(tabOf(parts), '1');
  assert.match(parts, /<span class="acts" id="rd-p_a" data-part data-home="p_a"><form[^>]*><input type="hidden" name="to" value="unread"><input type="hidden" name="back" value="\/\?p=p_a">/,
    'the Mark as unread of a home open beside the list, redrawn too');
  assert.equal((await send(env, '/read-all', { through: String(through), back: '/', tap: 'tap-00000003' })).status, 200, 'sent again');
  assert.deepEqual(raw.prepare(`SELECT kind, data FROM actions`).all().map((r: any) => [r.kind, r.data]), [['read_all', `{"through":${through}}`]]);
  // A through later than now reads up to now; without script, back where he was.
  const plain = await send(env, '/read-all', { through: String(Date.now() + DAY), back: '/all?sort=best' }, false);
  assert.equal(plain.status, 303);
  assert.equal(plain.headers.get('location'), '/all?sort=best');
  const last = JSON.parse(String((raw.prepare(`SELECT data FROM actions ORDER BY id DESC LIMIT 1`).get() as { data: string }).data)) as { through: number };
  assert.ok(last.through <= Date.now(), 'never later than now');
  assert.equal(tabOf(await html(env, '/all')), '');
  assert.match(await html(env, '/'), /<section class="calm"><p>All read\. The newest came (at \d\d:\d\d|yesterday)\.<\/p>/,
    'Mark all read or not, Today says when the newest came');
  for (const bad of [{ back: '/' }, { through: 'soon', back: '/' }, { through: '1', back: '/', tap: 'x' }])
    assert.equal((await send(env, '/read-all', bad)).status, 400, JSON.stringify(bad));
});
