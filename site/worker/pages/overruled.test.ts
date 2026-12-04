// When Dad replaces or takes back Mom's answer, only Mom sees the change on the row,
// until opening that home. Undo restores the answer and clears the notice. For a week,
// everyone except Dad also sees homes Dad removed at the end of the shortlist.
// Each query uses its own index.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browse, seedHunt, seedPerson, seedVerdicts, session, T0, testDb } from '../lib/testdb.ts';
import { OWNER, OWNER_HUNT } from '../people.ts';
import { addReaction, giveBack, NEWEST, TAKEN_OFF, takeBack, takenOff, undoReaction, UNREAD, unreadMarks, unreadOf } from '../store.ts';

const MOM = 'u_mom0000000';
const DAD = 'u_dad0000000';
const MOMS = 'h_mom0000000';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const mom = { person: MOM, hunt: MOMS };
const dad = { person: DAD, hunt: MOMS };
type Made = ReturnType<typeof testDb>;
type Env = Made['env'];

/** Mom and Dad hunt for themselves with Lena helping. p_1 is Modelsesteenweg 15. */
async function world(): Promise<Made> {
  const made = testDb();
  await seedVerdicts(made.env, [['p_1', 'opportunity', 78, T0], ['p_2', 'maybe', 55, T0]]);
  made.raw.exec(`UPDATE properties SET street = 'Modelsesteenweg', number = '15' WHERE id = 'p_1'`);
  seedPerson(made.raw, { id: MOM, email: 'mom@example.com', name: 'Mom' });
  seedPerson(made.raw, { id: DAD, email: 'dad@example.com', name: 'Dad' });
  seedHunt(made.raw, { id: MOMS, name: 'Mom & Dad', members: [[MOM, true, 1], [DAD, true, 2], [OWNER, false, 3]] });
  return made;
}

/** An answer on p_1 in Mom & Dad's, as the panel gives it: in place of the one standing. */
async function answer(env: Env, person: string, thumb: 1 | -1, at: number): Promise<void> {
  assert.equal(await addReaction(env, { person, hunt: MOMS }, 'p_1', thumb, null, null, at, null, '/p/p_1', { shortlist: true }), true);
}
/** The homes `person` has not read in the hunt, now. */
async function unreadFor(env: Env, person: string, hunt = MOMS) {
  const now = Date.now();
  return unreadOf(await unreadMarks(env, { person, hunt }, now), now);
}
const news = (rows: Awaited<ReturnType<typeof unreadFor>>) => rows.map((u) => [u.id, u.what, u.old, u.new, u.by]);
const page = async (env: Env, person: string, path: string) => (await browse(env, path, { headers: { cookie: await session(env, person) } })).text();
/** The sentence each row of a list says of an overrule, on a line of its own. */
const lines = (html: string) => [...html.matchAll(/<span class="uline[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]!);

const CHANGED = 'Dad changed your answer to “Not for us”. You had said “Worth a visit”.';
const TAKEN = 'Dad took back your “Worth a visit”.';

test('Mom is told, once, that Dad changed her answer: her Unread row says it, and opening the home reads it', async () => {
  const { env } = await world();
  const at = Date.now() - 2 * HOUR;
  await answer(env, MOM, 1, at);
  await answer(env, DAD, -1, at + 60_000);
  assert.deepEqual(news(await unreadFor(env, MOM)), [['p_1', 'changed', '1', '-1', DAD]]);
  const today = await page(env, MOM, '/');
  assert.deepEqual(lines(today), [CHANGED], 'once, on the home’s row');
  assert.doesNotMatch(today, /<span class="(?:words|stand)">[^<]*your answer/, 'never in .words or .stand');
  assert.doesNotMatch(today, /<b class="ureason[^"]*"[^>]*>[^<]+<\/b>/, 'nor in the facts line, which is cut');
  // Her page of the home says it at body size; that look reads it.
  assert.ok((await page(env, MOM, '/p/p_1')).includes(`<p class="news u-over">${CHANGED}</p>`));
  assert.deepEqual(await unreadFor(env, MOM), [], 'opening the home read it');
});

test('Mom is told that Dad took her answer back', async () => {
  const { env } = await world();
  await answer(env, MOM, 1, Date.now() - 2 * HOUR);
  assert.equal(await takeBack(env, dad, 'p_1', Date.now() - HOUR, '/p/p_1', { over: MOM }), true);
  assert.deepEqual(news(await unreadFor(env, MOM)), [['p_1', 'taken', '1', null, DAD]]);
  assert.deepEqual(lines(await page(env, MOM, '/')), [TAKEN]);
});

test('no news once Dad gives it back, or undoes his answer', async () => {
  {
    const { env } = await world();
    const momsAt = Date.now() - 3 * HOUR;
    await answer(env, MOM, 1, momsAt);
    assert.equal(await takeBack(env, dad, 'p_1', Date.now() - 2 * HOUR, '/p/p_1', { over: MOM }), true);
    assert.equal((await unreadFor(env, MOM)).length, 1, 'taken back: news');
    assert.equal(await giveBack(env, dad, 'p_1', momsAt, Date.now() - HOUR), true);
    assert.deepEqual(news(await unreadFor(env, MOM)), [], 'given back: none');
  }
  {
    const { env } = await world();
    await answer(env, MOM, 1, Date.now() - 3 * HOUR);
    const dadsAt = Date.now() - 2 * HOUR;
    await answer(env, DAD, -1, dadsAt);
    assert.equal((await unreadFor(env, MOM)).length, 1, 'changed: news');
    assert.equal(await undoReaction(env, dad, 'p_1', dadsAt, Date.now() - HOUR, '/p/p_1', { how: 'undo' }), true);
    assert.deepEqual(news(await unreadFor(env, MOM)), [], 'his answer undone, hers back: none');
  }
});

test('Dad is told nothing of his own act; Lena, who never answered it, nothing either', async () => {
  const { env } = await world();
  await answer(env, MOM, 1, Date.now() - 2 * HOUR);
  await answer(env, DAD, -1, Date.now() - HOUR);
  assert.equal((await unreadFor(env, MOM)).length, 1, 'Mom is told');
  assert.deepEqual(news(await unreadFor(env, DAD)), []);
  assert.deepEqual(news(await unreadFor(env, OWNER)), []);
  assert.deepEqual(lines(await page(env, DAD, '/')), []);
  assert.deepEqual(lines(await page(env, MOM, '/')), [CHANGED], 'the same page of Mom\'s has the line');
});

test('the trace shows for a week, to everyone but Dad, and not once the home is back', async () => {
  const { env } = await world();
  const at = Date.now() - 2 * HOUR;
  await answer(env, MOM, 1, at);                       // Watching
  await answer(env, DAD, -1, at + 60_000);             // Dad's "Not for us" removes it from the shortlist.
  const off = [{ id: 'p_1', by: DAD, street: 'Modelsesteenweg 15' }];
  assert.deepEqual(await takenOff(env, mom, Date.now()), off);
  assert.deepEqual(await takenOff(env, { person: OWNER, hunt: MOMS }, Date.now()), off, 'the helper too');
  assert.deepEqual(await takenOff(env, dad, Date.now()), [], 'not Dad, who did it');
  assert.deepEqual(await takenOff(env, mom, at + 8 * DAY), [], 'a week, no more');
  // Today shows a home only once. While the change is in Mom's Unread, it appears only there. After that it moves to the shortlist.
  assert.doesNotMatch(await page(env, MOM, '/'), /class="trace"/, 'unread: in Unread alone');
  await page(env, MOM, '/p/p_1');
  assert.match(await page(env, MOM, '/'),
    /<div class="sect"><h2>Your shortlist<\/h2><\/div><ul class="trace" aria-label="Taken off your shortlist this week"><li><a href="\/p\/p_1">Taken off by Dad: <b>Modelsesteenweg 15<\/b><\/a><\/li><\/ul>/);
  // Back on the shortlist: Mom says "Worth a visit" again.
  await answer(env, MOM, 1, Date.now() - HOUR);
  assert.deepEqual(await takenOff(env, mom, Date.now()), []);
  assert.doesNotMatch(await page(env, MOM, '/'), /class="trace"/);
});

test('both reads are index-led: the plans name actions_overruled and actions_status', () => {
  const { raw } = testDb();
  const plan = (sql: string, ...args: unknown[]) => (raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as Array<{ detail: string }>).map((r) => r.detail).join(' | ');
  assert.match(plan(UNREAD, 0, 0, MOM, MOMS), /USING (?:COVERING )?INDEX actions_overruled/);
  assert.match(plan(NEWEST, 0, MOM, MOMS), /USING (?:COVERING )?INDEX actions_overruled/);
  assert.match(plan(TAKEN_OFF, MOMS, 0), /USING (?:COVERING )?INDEX actions_status/);
});

test('the owner\'s own undos are not read by the news: the index it reads holds overrules alone', async () => {
  const { env, raw } = await world();
  // In Lena's hunt, repeat an answer and its Undo or a take-back ten times.
  const owner = { person: OWNER, hunt: OWNER_HUNT };
  for (let k = 0; k < 10; k++) {
    const at = Date.now() - (k + 3) * HOUR;
    assert.equal(await addReaction(env, owner, 'p_2', 1, null, null, at, null, '/p/p_2', { shortlist: true }), true);
    assert.equal(await undoReaction(env, owner, 'p_2', at, at + 1_000, '/p/p_2', { how: k % 2 ? 'undo' : 'take-back' }), true);
  }
  await answer(env, MOM, 1, Date.now() - 2 * HOUR);
  await answer(env, DAD, -1, Date.now() - HOUR);       // one overrule, in Mom & Dad's
  const count = (sql: string) => (raw.prepare(sql).get() as { n: number }).n;
  assert.equal(count(`SELECT COUNT(*) AS n FROM actions WHERE kind = 'undo' AND person_id = '${OWNER}'`), 10);
  assert.equal(count(`SELECT COUNT(*) AS n FROM actions INDEXED BY actions_overruled WHERE kind = 'undo' AND json_extract(data, '$.over') IS NOT NULL`), 1,
    'the index holds the overrule alone');
  assert.deepEqual(news(await unreadFor(env, OWNER, OWNER_HUNT)), []);
});
