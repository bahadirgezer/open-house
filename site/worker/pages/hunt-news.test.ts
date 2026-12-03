// What is news, and what reads it, is per person and hunt, down to each check store.ts UNREAD and
// NEWEST make: an answer takes an opportunity's news away in its own hunt alone; a price down is news only to a person who knew the home, by their own opens; anything a
// person does on a home reads it for them alone; and Today's "All read." says when its own hunt's
// newest news came. Opening a home reads it in each of the person's hunts in the same call as the
// read of what is kept (unreadMarks): for a person in two hunts too, the page they opened says it is
// read, and the next look works nothing out again. In every test another hunt's or another person's
// rows are there, and a check that let them through would show here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, INPUT, seedHunt, seedPerson, session, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { marksKey } from '../lib/cache.ts';

const NOW = Date.now();
const H = 3_600_000;
const MOM = 'u_mom0000000';
const MOMS = 'h_mom0000000';
const DAD = 'u_dad0000000';
type Env = Parameters<typeof browse>[0];

/** p_1, judged an opportunity for the owner's hunt ten days ago, its opportunity claimed an hour ago
 *  in each hunt of `hunts`; and Mom, in a hunt of her own, with Dad in it too (`dad`) and the owner
 *  helping with it (`helps`). */
function seeded(hunts: string[], o: { dad?: boolean; helps?: boolean } = {}) {
  const made = testDb();
  const { raw } = made;
  const seen = NOW - 10 * 24 * H;
  raw.prepare(`INSERT INTO runs (id, kind, started, finished, status) VALUES ('r_0', 'normal', 1000, 1000, 'done')`).run();
  raw.prepare(`INSERT INTO inputs (hash, json, at) VALUES (?, ?, 1000)`).run(INPUT.hash, INPUT.json);
  raw.prepare(`INSERT INTO properties (id, postcode, street, number, type, bedrooms, price, living_m2, status, first_seen, last_seen)
               VALUES ('p_1', '2800', 'Teststraat', '1', 'apartment', 2, 400000, 95, 'for_sale', ?, ?)`).run(seen, seen);
  raw.prepare(`INSERT INTO verdicts (id, property_id, run_id, at, stage, tier, score, why, input_hash, judge_version, models)
               VALUES ('p_1:r_0:final', 'p_1', 'r_0', ?, 'final', 'opportunity', 80, 'why', ?, 'jv', 't')`).run(seen, INPUT.hash);
  seedPerson(raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  if (o.dad) seedPerson(raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1],
    ...(o.dad ? [[DAD, true, 3] as [string, boolean, number]] : []), ...(o.helps ? [[OWNER, false, 2] as [string, boolean, number]] : [])] });
  for (const hunt of hunts) {
    raw.prepare(`INSERT INTO pushes (hunt_id, kind, key, at, sent_at, title, message, click) VALUES (?, 'opportunity', 'p_1', ?, ?, 'Opportunity', 'pushed', '/p/p_1?via=push')`)
      .run(hunt, NOW - H, NOW - H);
  }
  return made;
}

const as = async (env: Env, person: string, path: string, init: RequestInit = {}) =>
  browse(env, path, { redirect: 'manual', ...init, headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin', ...(init.headers ?? {}) } });
const html = async (env: Env, person: string, path: string) => (await as(env, person, path)).text();
/** The homes Today shows `person` as unread: each row with its dot. */
const unreadToday = async (env: Env, person: string) =>
  [...new Set([...(await html(env, person, '/')).matchAll(/id="rm-(p_[a-z0-9_]+)" data-part data-home="[^"]*"(?: data-hunt="[^"]*")?><i class="udot"/g)].map((m) => m[1]!))];
let taps = 0;
/** A tap of `person`'s page, as its script sends it (x-live), with its own id. */
const click = (env: Env, person: string, path: string, fields: Record<string, string>) =>
  as(env, person, path, { method: 'POST', body: new URLSearchParams({ tap: `tap-news-${String(++taps).padStart(4, '0')}`, ...fields }), headers: { 'x-live': '1' } });
/** What Today says once all is read: "All read.", and when the newest news came. */
const calm = (page: string) => /<section class="calm"><p>([^<]*)<\/p>/.exec(page)?.[1] ?? null;
/** The count on Today's tab: '' when nothing is unread. */
const tabOf = (page: string) => /<b class="tbadge" id="tab-unread" data-part>(?:<span class="vh">, <\/span>(\d+|99\+)<span class="vh"> unread<\/span>)?<\/b>/.exec(page)?.[1] ?? '';
/** What a home's page offers at its top: Mark as read while it is unread, Mark as unread once read. */
const readBarOf = (page: string, id: string) => new RegExp(`<span class="acts" id="rd-${id}" data-part data-home="${id}"(?: data-hunt="[^"]*")?>[^]*?<button class="link hit"[^>]*>([^<]*)</button>`).exec(page)?.[1];
const opened = (raw: DatabaseSync, person: string, hunt: string, id: string, at: number) =>
  raw.prepare(`INSERT INTO opens (at, property_id, screen, person_id, hunt_id) VALUES (?, ?, 'page', ?, ?)`).run(at, id, person, hunt);

test('Mom answering a home takes its news away in her hunt alone: still unread for the owner', async () => {
  const { env } = seeded([OWNER_HUNT, MOMS], { dad: true });
  for (const person of [OWNER, MOM, DAD]) assert.deepEqual(await unreadToday(env, person), ['p_1'], person);
  assert.equal((await click(env, MOM, '/p/p_1/react', { thumb: '1', hunt: MOMS, home: 'p_1' })).status, 200);
  assert.deepEqual(await unreadToday(env, DAD), [], 'their hunt answered it: no longer news to Dad, who never opened it');
  assert.deepEqual(await unreadToday(env, OWNER), ['p_1'], 'his hunt has not answered it: still news to him');
});

test('a price down is news only to whoever knew the home: Dad\'s open does not make it Mom\'s', async () => {
  const { env, raw } = seeded([], { dad: true });
  opened(raw, DAD, MOMS, 'p_1', NOW - 3 * H);
  raw.prepare(`INSERT INTO events (property_id, listing_key, at, kind, old, new, ingested_at) VALUES ('p_1', '', ?, 'price', '420000', '400000', ?)`).run(NOW - H, NOW - H);
  assert.deepEqual(await unreadToday(env, DAD), ['p_1'], 'Dad opened it before: its price down is news to him');
  assert.deepEqual(await unreadToday(env, MOM), [], 'Mom never opened it: not news to her');
});

test('Dad marking a home reads it for him alone: it stays unread for Mom', async () => {
  const { env } = seeded([MOMS], { dad: true });
  assert.equal((await click(env, DAD, '/p/p_1/mark/light', { value: '1', hunt: MOMS, home: 'p_1' })).status, 200);
  assert.deepEqual(await unreadToday(env, DAD), [], 'his mark read it, for him');
  assert.deepEqual(await unreadToday(env, MOM), ['p_1'], 'still unread for Mom');
});

test('Today, all read, says when its own hunt\'s newest news came, never another hunt\'s', async () => {
  const { env } = seeded([OWNER_HUNT]);
  assert.equal(calm(await html(env, MOM, '/')), 'All read.', 'her hunt has had no news');
  assert.equal((await as(env, OWNER, '/p/p_1')).status, 200);
  assert.match(calm(await html(env, OWNER, '/')) ?? '', /^All read\. The newest came (at \d\d?:\d\d|yesterday)\.$/, 'his hunt\'s push, read by him: when it came');
});

test('another hunt\'s marks are worked out without when its newest came; its own Today works that out', async () => {
  // When the newest news came (store.ts NEWEST, thousands of rows in a hunt that has run a while) is drawn by Today's "All read" alone, for the page's hunt. A page of one hunt works the others' marks out
  // without it, and keeps them so; the other hunt's Today, all read, works it out then.
  const { env, raw } = seeded([MOMS], { helps: true });
  const kept = () => JSON.parse((raw.prepare(`SELECT value FROM cached WHERE key = ?`).get(marksKey(MOMS, OWNER)) as { value: string }).value) as { latest?: number | null };
  assert.deepEqual(await unreadToday(env, OWNER), [], 'his own hunt has no news');
  assert.equal('latest' in kept(), false, 'Mom & Dad\'s marks, worked out on his own hunt\'s Today: without it');
  assert.equal((await as(env, OWNER, `/p/p_1?c=${MOMS}`)).status, 200);
  assert.match(calm(await html(env, OWNER, `/?c=${MOMS}`)) ?? '', /^All read\. The newest came (at \d\d?:\d\d|yesterday)\.$/, 'their push, read by him: when it came');
  assert.equal(typeof kept().latest, 'number', 'and kept with it');
});

test('a person in two hunts opening a home: its page and its tab say it is read', async () => {
  const { env } = seeded([OWNER_HUNT], { helps: true });
  assert.deepEqual(await unreadToday(env, OWNER), ['p_1'], 'what he has read, worked out and kept');
  const page = await html(env, OWNER, '/p/p_1');
  assert.equal(readBarOf(page, 'p_1'), 'Mark as unread', 'his open read it');
  assert.equal(tabOf(page), '', 'nothing left unread on his tab');
});

test('a person in two hunts opening a home: the next look at Today reads what the open kept, and works nothing out', async () => {
  const { env, calls } = seeded([OWNER_HUNT], { helps: true });
  await html(env, OWNER, '/');
  assert.equal((await as(env, OWNER, '/p/p_1')).status, 200);
  calls();
  assert.deepEqual(await unreadToday(env, OWNER), []);
  const first = calls();
  assert.deepEqual(await unreadToday(env, OWNER), []);
  assert.equal(first, calls(), 'the first look after his open costs what the next one does: nothing was worked out again');
});
