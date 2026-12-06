// Each reader's own Unread. A person's kept marks in a hunt stand on their own counter (0034's reader_versions), the hunt's answers and its
// pushes, never on what another member opens or reads; every hunt's marks are read, kept or worked out
// together (store.ts huntsMarks), an open stored and applied in each; and Unread reads its hunt's own
// pushes (0032's pushes_hunt_at).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { browse, session, testDb, type Made } from '../lib/testdb.ts';
import { add, DAD, HOUR, LISA, LISAS, MOM, MOMS, threeHunts, twoHunts } from '../lib/hunts-fixture.ts';
import { OWNER, OWNER_HUNT, whoIs } from '../people.ts';
import { addReaction, huntsMarks, NEWEST, STAYS, UNREAD, unreadCount, unreadMarks, unreadOf } from '../store.ts';

type Env = Made['env'];
const DAY = 24 * HOUR;

const page = async (env: Env, person: string, path: string): Promise<string> => {
  const res = await browse(env, path, { headers: { cookie: await session(env, person) } });
  assert.equal(res.status, 200, `${path}, as ${person}`);
  return res.text();
};
/** A tap without script: a form's post, answered with where it goes. */
async function tap(env: Env, person: string, path: string, fields: Record<string, string>): Promise<void> {
  const res = await browse(env, path, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual',
    headers: { cookie: await session(env, person), 'sec-fetch-site': 'same-origin' } });
  assert.equal(res.status, 303, `${path}: ${res.status} ${await res.clone().text()}`);
}
/** Today's badge: how many homes the page's hunt has unread for its reader (lib/html.ts). */
const badge = (html: string): number => Number(/id="tab-unread"[^>]*>(?:<span class="vh">, <\/span>(\d+))?/.exec(html)?.[1] ?? 0);

/** Whether `go` makes the database work Unread out for `hunt`: UNREAD or NEWEST, bound to it. */
async function worksOut(made: Made, hunt: string, go: () => Promise<unknown>): Promise<boolean> {
  const seen = { hit: false, live: true };
  made.between((sql, args) => (/\bnews AS \(/.test(sql) || /\bAS latest$/.test(sql)) && args.includes(hunt), async () => { if (seen.live) seen.hit = true; });
  await go();
  seen.live = false;
  return seen.hit;
}

/** The reader's own counter in the hunt (0034), or null before their first open or action there. */
const readerOf = (raw: DatabaseSync, hunt: string, person: string): number | null =>
  (raw.prepare(`SELECT unread FROM reader_versions WHERE hunt_id = ? AND person_id = ?`).get(hunt, person) as { unread: number } | undefined)?.unread ?? null;

/** Mom & Dad's alerts of p_1 and p_3 (twoHunts) sent two hours ago, so they are news now. */
function recent(raw: DatabaseSync): void {
  raw.prepare(`UPDATE pushes SET at = ? WHERE hunt_id = ?`).run(Date.now() - 2 * HOUR, MOMS);
}

test('another member\'s open or answer leaves your kept marks', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  recent(raw);
  // Mom & Dad's Today, for the owner: its marks worked out, and kept.
  await page(env, OWNER, `/?c=${MOMS}`);
  await page(env, MOM, '/p/p_2');
  assert.equal(await worksOut(made, MOMS, () => page(env, OWNER, `/?c=${MOMS}`)), false, 'after Mom opens a home, the owner\'s next page reads Mom & Dad\'s marks from what is kept');
  // An answer of Mom's on a home nobody else answered moves Mom & Dad's answers alone.
  await page(env, OWNER, '/');
  await tap(env, MOM, '/p/p_3/react', { thumb: '1', home: 'p_3', was: '', hunt: MOMS });
  assert.equal(await worksOut(made, OWNER_HUNT, () => page(env, OWNER, '/')), false, 'the owner\'s own hunt\'s marks stay kept');
});

test('an overrule still makes the overruled person\'s marks be worked out', async () => {
  const made = await twoHunts();
  const { env } = made;
  const at = Date.now() - 2 * HOUR;
  assert.equal(await addReaction(env, { person: MOM, hunt: MOMS }, 'p_2', 1, null, null, at, null, '/p/p_2', { shortlist: true }), true);
  await page(env, MOM, '/');
  // Dad's answer in place of Mom's: news for Mom alone, which nothing of Mom's own moved.
  assert.equal(await addReaction(env, { person: DAD, hunt: MOMS }, 'p_2', -1, null, null, at + 60_000, null, '/p/p_2', { shortlist: true }), true);
  assert.equal(await worksOut(made, MOMS, () => page(env, MOM, '/')), true, 'Mom\'s marks are worked out again');
  const now = Date.now();
  assert.deepEqual(unreadOf(await unreadMarks(env, { person: MOM, hunt: MOMS }, now), now).map((u) => [u.id, u.what, u.by]), [['p_2', 'changed', DAD]]);
});

test('a first open moves the reader\'s counter', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  recent(raw);
  assert.equal(badge(await page(env, DAD, '/')), 2, 'Dad\'s Today: p_1 and p_3, kept');
  assert.equal(readerOf(raw, MOMS, DAD), null, 'Dad has opened nothing');
  await page(env, DAD, '/p/p_3');
  assert.equal(readerOf(raw, MOMS, DAD), 1, 'a first open makes Dad\'s row, at 1');
  // So Dad's kept marks moved by exactly the open, and were kept again with it.
  let today = '';
  assert.equal(await worksOut(made, MOMS, async () => { today = await page(env, DAD, '/'); }), false, 'Dad\'s next page reads his marks from what is kept');
  assert.equal(badge(today), 1, 'with p_3 read');
});

test('the hunt\'s own counters still move, for the Worker before this one', async () => {
  // Opens and actions still move the hunt's unread (0034), which the Worker before it keeps Unread under
  // between `migrations apply` and `deploy`; a push moves it, and `pushed`.
  const { env, raw } = await twoHunts();
  const hunt = () => ({ ...(raw.prepare(`SELECT unread, pushed FROM hunt_versions WHERE hunt_id = ?`).get(MOMS) as { unread: number; pushed: number }) });
  let was = hunt();
  await page(env, MOM, '/p/p_2');
  assert.deepEqual(hunt(), { unread: was.unread + 1, pushed: was.pushed }, 'an open');
  was = hunt();
  await tap(env, MOM, '/p/p_2/read', { to: 'unread', back: '/p/p_2', home: 'p_2', hunt: MOMS });
  assert.deepEqual(hunt(), { unread: was.unread + 1, pushed: was.pushed }, 'an action: Mark as unread');
  was = hunt();
  add(raw, 'pushes', { hunt_id: MOMS, kind: 'opportunity', key: 'p_2', at: Date.now(), title: 'Opportunity', message: 'theirs', click: '/p/p_2?via=push' });
  assert.deepEqual(hunt(), { unread: was.unread + 1, pushed: was.pushed + 1 }, 'a push of an opportunity');
});

test('opening a home keeps every hunt\'s marks, on the opening page itself', async () => {
  const made = await twoHunts();
  const { env, raw } = made;
  recent(raw);
  assert.equal(badge(await page(env, OWNER, `/?c=${MOMS}`)), 2, 'Mom & Dad\'s Today, for the owner: p_1 and p_3');
  // The owner opens p_1 on their own hunt's page: the open is stored in both hunts, and applied to each
  // hunt's kept marks on that page, with no UNREAD or NEWEST for Mom & Dad's.
  assert.equal(await worksOut(made, MOMS, () => page(env, OWNER, '/p/p_1')), false, 'the opening page');
  let today = '';
  assert.equal(await worksOut(made, MOMS, async () => { today = await page(env, OWNER, `/?c=${MOMS}`); }), false, 'and Mom & Dad\'s Today after it');
  assert.equal(badge(today), 1, 'p_1 read in Mom & Dad\'s too');
});

test('each hunt\'s count is its Today\'s badge', async () => {
  const made = await threeHunts();
  const { env, raw } = made;
  recent(raw);
  add(raw, 'pushes', { hunt_id: LISAS, kind: 'opportunity', key: 'p_2', at: Date.now() - HOUR, title: 'Opportunity', message: 'Lisa\'s', click: '/p/p_2' });
  /** Every hunt's count from huntsMarks, as kept, each equal to its Today's badge and to the count worked out anew. */
  const counts = async (when: string): Promise<Record<string, number>> => {
    const now = Date.now();
    const who = (await whoIs(env, OWNER))!;
    const kept = await huntsMarks(env, who, now);
    assert.deepEqual([...kept.keys()].sort(), who.hunts.map((m) => m.hunt).sort(), `${when}: every hunt of theirs, and none else`);
    const out: Record<string, number> = {};
    for (const { hunt } of who.hunts) {
      out[hunt] = unreadCount(kept.get(hunt)!, now);
      assert.equal(badge(await page(env, OWNER, `/?c=${hunt}`)), out[hunt], `${when}: ${hunt}'s Today`);
    }
    await env.DB.prepare(`DELETE FROM cached`).run();
    const fresh = await huntsMarks(env, who, now);
    for (const { hunt } of who.hunts) assert.equal(unreadCount(fresh.get(hunt)!, now), out[hunt], `${when}: ${hunt}'s count, worked out anew`);
    return out;
  };
  assert.deepEqual(await counts('at first'), { [OWNER_HUNT]: 1, [MOMS]: 2, [LISAS]: 1 });
  await page(env, OWNER, '/p/p_3');
  assert.deepEqual(await counts('after an open'), { [OWNER_HUNT]: 1, [MOMS]: 1, [LISAS]: 1 }, 'p_3 read in Mom & Dad\'s');
  await tap(env, OWNER, '/p/p_1/react', { thumb: '1', home: 'p_1', was: '', hunt: OWNER_HUNT });
  assert.deepEqual(await counts('after an answer in the owner\'s hunt'), { [OWNER_HUNT]: 0, [MOMS]: 1, [LISAS]: 1 });
  await tap(env, OWNER, '/read-all', { through: String(Date.now()), back: '/', hunt: LISAS });
  assert.deepEqual(await counts('after Mark all read in Lisa\'s'), { [OWNER_HUNT]: 0, [MOMS]: 1, [LISAS]: 0 }, 'it clears that hunt alone');
  await tap(env, DAD, '/p/p_1/react', { thumb: '-1', home: 'p_1', was: '', hunt: MOMS });
  assert.deepEqual(await counts('after an answer in Mom & Dad\'s'), { [OWNER_HUNT]: 0, [MOMS]: 0, [LISAS]: 0 });
  raw.prepare(`UPDATE members SET removed_at = ? WHERE hunt_id = ? AND person_id = ?`).run(Date.now(), LISAS, OWNER);
  assert.deepEqual(await counts('after a removal from Lisa\'s'), { [OWNER_HUNT]: 0, [MOMS]: 0 });
  assert.ok(LISA);
});

test('Unread reads its hunt\'s own pushes', () => {
  // By pushes_hunt_at (0032), not every hunt's opportunity pushes. What it reads, in
  // D1's own count, with 150 pushes in another hunt: budget-rows.test.ts.
  const { raw } = testDb();
  const now = Date.now();
  const plan = (sql: string, args: unknown[]) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail).join('\n');
  for (const [what, sql, args] of [['UNREAD', UNREAD, [now - 30 * DAY, now - STAYS, OWNER, MOMS]], ['NEWEST', NEWEST, [now - 30 * DAY, OWNER, MOMS]]] as const) {
    const p = plan(sql, [...args]);
    assert.match(p, /\bpushes_hunt_at\b/, `${what}: ${p}`);
    assert.doesNotMatch(p, /\bpushes_opportunity_at\b/, what);
  }
});

test('Mark all read is read from the window\'s start', () => {
  // A mark's line is never later than its own time (pages/read.ts: through ≤ now, and the action's at
  // is now), so a mark from before the window cannot move the line past the window's start: the index
  // skips them, where it read every mark of every person.
  const { raw } = testDb();
  const now = Date.now();
  const plan = (raw.prepare(`EXPLAIN QUERY PLAN ${UNREAD}`).all(now - 30 * DAY, now - STAYS, OWNER, MOMS) as Array<{ detail: string }>).map((r) => r.detail).join('\n');
  assert.match(plan, /^SEARCH actions USING INDEX actions_kind \(kind=\? AND at>\?\)$/m, plan);
});
