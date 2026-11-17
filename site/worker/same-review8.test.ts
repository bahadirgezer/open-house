// The same-home question: which of his answers count for a home, followed all the
// way up. An answer on a home speaks for the ads in it only when said after they came into it,
// however deep; a home an ad has left never speaks for it again. Made-up homes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ntfyInbox } from './lib/testdb.ts';
import { answersThatCount, huntSql, notTurnedAway } from './store.ts';
import { ad, click, finish, H, ok, RUN, testDb } from './same-home-common.ts';
import { OWNER_HUNT } from './people.ts';

/** The owner's rule for a home still on their lists (store.ts notTurnedAway). */
const NOT_TURNED_AWAY = notTurnedAway(huntSql(OWNER_HUNT));

ntfyInbox();
const KEY: Record<string, string> = { p_a: 'site-a:1', p_b: 'site-e:2', p_c: 'site-b:3', p_d: 'site-c:4', p_e: 'site-g:5', p_x: 'site-a:6', p_j: 'site-b:8' };
const top = (raw: any, id: string) => String(raw.prepare(`SELECT COALESCE(merged_into, id) AS t FROM properties WHERE id = ?`).get(id)!.t);
const counted = async (env: any, id: string) => (await answersThatCount(env, OWNER_HUNT, id)).map((r) => `${r.id}:${r.thumb}`).sort().join(' ');
const listed = (raw: any) => (raw.prepare(`SELECT p.id FROM properties p WHERE p.merged_into IS NULL AND ${NOT_TURNED_AWAY} ORDER BY p.id`).all() as any[]).map((r) => r.id).join(' ');
// What stands on a home: its answer, or else its last take-back. A tap names it, as the page does.
const at = (raw: any, id: string) => raw.prepare(`SELECT COALESCE((SELECT at FROM reactions WHERE property_id = ?1 AND undone_at IS NULL ORDER BY at DESC, id DESC LIMIT 1), (SELECT MAX(undone_at) FROM reactions WHERE property_id = ?1)) AS at`).get(id)?.at;

/** Homes seen in this order, each with its own ad and a note, so the one seen first stays. */
async function seen(ids: string[]) {
  const { env, raw } = testDb();
  let r = 1;
  for (const id of ids) await ok(env, { run: RUN(r++), properties: [H(id, String(r))], listings: [ad(KEY[id]!, id)] });
  await finish(env);
  for (const id of ids) assert.equal((await click(env, `/p/${id}/note`, { body: 'seen', home: id })).status, 200);
  return { env, raw, r };
}
type St = Awaited<ReturnType<typeof seen>>;
async function same(st: St, a: string, b: string) {
  await ok(st.env, { run: RUN(st.r++), candidates: [{ a: top(st.raw, a), b: top(st.raw, b), reason: 'same building' }] });
  const id = Number(st.raw.prepare(`SELECT MAX(id) AS id FROM match_candidates`).get()!.id);
  assert.equal((await click(st.env, `/same/${id}`, { answer: 'same' })).status, 200);
  return id;
}
const react = async (st: St, h: string, thumb: '1' | '-1') => assert.equal((await click(st.env, `/p/${h}/react`, { thumb, home: h, was: String(at(st.raw, h) ?? '') })).status, 200);
const takeBack = async (st: St, h: string) => assert.equal((await click(st.env, `/p/${h}/react`, { thumb: '0', home: h, was: String(at(st.raw, h)) })).status, 200);
const notThis = async (st: St, id: string) => { const t = top(st.raw, id); assert.equal((await click(st.env, `/p/${t}/separate`, { listing: KEY[id]!, home: t })).status, 200); };
async function undoLast(st: St) {
  const last = st.raw.prepare(`SELECT id, json_extract(data, '$.pair') AS pair FROM actions WHERE kind = 'same' ORDER BY id DESC LIMIT 1`).get() as any;
  assert.equal((await click(st.env, `/same/${last.pair}`, { answer: 'undo', undoes: String(last.id) })).status, 200);
}

test('two deep: a No on the outer home said before the outer join does not speak for the inner ad; said after it, it does', async () => {
  const st = await seen(['p_c', 'p_a', 'p_b']);
  await react(st, 'p_b', '1');                 // Worth a visit on B
  await same(st, 'p_a', 'p_b');                // B into A
  await react(st, 'p_c', '-1');                // Not for me on C, a home of its own then
  await same(st, 'p_a', 'p_c');                // A, with B, into C
  assert.equal(top(st.raw, 'p_b'), 'p_c');
  assert.equal(await counted(st.env, 'p_c'), 'p_b:1 p_c:-1');
  await takeBack(st, 'p_c'); await react(st, 'p_c', '-1');   // said again on C, after the join: it speaks for A and B
  assert.equal(await counted(st.env, 'p_c'), 'p_c:-1');
});

test('Not this home on the outer join: the home the ads left never speaks for them again, and Undo puts back what it said', async () => {
  const st = await seen(['p_c', 'p_a', 'p_b']);
  await react(st, 'p_a', '-1');                // A's own No, before B came
  await react(st, 'p_b', '1');                 // B's Yes
  await same(st, 'p_a', 'p_b');                // B into A: B's Yes stands
  await same(st, 'p_a', 'p_c');                // A, with B, into C
  await react(st, 'p_c', '-1');                // No on C: it speaks for both
  assert.equal(await counted(st.env, 'p_c'), 'p_c:-1');
  await notThis(st, 'p_a');                    // A, with B, leaves C
  assert.equal(top(st.raw, 'p_a'), 'p_a'); assert.equal(top(st.raw, 'p_b'), 'p_a');
  assert.equal(await counted(st.env, 'p_a'), 'p_a:-1 p_b:1', 'C is left: its No no longer speaks for B');
  assert.equal(listed(st.raw).includes('p_a'), true);
  await takeBack(st, 'p_c'); await react(st, 'p_c', '-1');   // said again on C, after A left it
  assert.equal(await counted(st.env, 'p_a'), 'p_a:-1 p_b:1', 'C, a home B has left, never speaks for it: taking a join apart is no join');
  await undoLast(st);                          // the Undo of Not this home: as it was
  assert.equal(top(st.raw, 'p_b'), 'p_c');
  assert.equal(await counted(st.env, 'p_c'), 'p_c:-1');
});

test('three deep: his No on the top home, said after every join, speaks for the ad at the bottom', async () => {
  const st = await seen(['p_e', 'p_c', 'p_a', 'p_b']);
  await react(st, 'p_b', '1');
  await same(st, 'p_a', 'p_b');                // B into A
  await same(st, 'p_a', 'p_c');                // A into C
  await same(st, 'p_c', 'p_e');                // C into E
  assert.equal(top(st.raw, 'p_b'), 'p_e');
  assert.equal(await counted(st.env, 'p_e'), 'p_b:1');
  await react(st, 'p_e', '-1');                // No on E, after every join
  assert.equal(await counted(st.env, 'p_e'), 'p_e:-1');
});

test('one home holding ads that came by different ways: each is heard on its own way up, and the list agrees with the page', async () => {
  const st = await seen(['p_c', 'p_a', 'p_b', 'p_d', 'p_e']);
  await react(st, 'p_b', '1');
  await same(st, 'p_a', 'p_b');                // B into A
  await react(st, 'p_a', '-1');                // speaks for B
  await react(st, 'p_e', '1');
  await same(st, 'p_d', 'p_e');                // E into D
  await react(st, 'p_c', '-1');                // C's own, before A and D come
  await same(st, 'p_a', 'p_c');                // A, with B, into C
  await same(st, 'p_d', 'p_c');                // D, with E, into C
  assert.deepEqual(['p_a', 'p_b', 'p_d', 'p_e'].map((x) => top(st.raw, x)), ['p_c', 'p_c', 'p_c', 'p_c']);
  assert.equal(await counted(st.env, 'p_c'), 'p_a:-1 p_c:-1 p_e:1');
  assert.equal(listed(st.raw), 'p_c', 'E\'s Yes stands: listed');
  await takeBack(st, 'p_c'); await react(st, 'p_c', '-1');
  assert.equal(await counted(st.env, 'p_c'), 'p_c:-1');
  assert.equal(listed(st.raw), '');
});

test('an Undo puts back an outer join older than the inner one: a home speaks for the inner ad only after both', async () => {
  const st = await seen(['p_c', 'p_a', 'p_b']);
  await react(st, 'p_b', '1');                 // Worth a visit on B
  const ac = await same(st, 'p_a', 'p_c');     // A into C
  assert.equal((await click(st.env, `/same/${ac}`, { answer: 'different' })).status, 200);   // Two homes: A leaves C
  await react(st, 'p_c', '-1');                // Not for me on C, alone then
  await same(st, 'p_a', 'p_b');                // B into A
  const two = String(st.raw.prepare(`SELECT MAX(id) AS id FROM actions WHERE kind = 'same' AND json_extract(data, '$.pair') = ?`).get(ac)!.id);
  assert.equal((await click(st.env, `/same/${ac}`, { answer: 'undo', undoes: two })).status, 200);   // A, with B now, back into C, dated from the first join
  assert.equal(top(st.raw, 'p_b'), 'p_c');
  assert.equal(await counted(st.env, 'p_c'), 'p_b:1 p_c:-1', 'C\'s No was said before B came into A: it does not speak for B');
});

test('an ad merged before joins were written down: what he says on its home after his last word on it speaks for it', async () => {
  const st = await seen(['p_x', 'p_j']);
  await react(st, 'p_j', '1');                 // Worth a visit on J, a home of its own then
  // Merged as it was before joins were written down.
  st.raw.exec(`UPDATE properties SET merged_into = 'p_x' WHERE id = 'p_j'; UPDATE listings SET property_id = 'p_x' WHERE property_id = 'p_j'`);
  assert.equal(await counted(st.env, 'p_x'), 'p_j:1');
  await react(st, 'p_x', '-1');                // Not for me on X, after it
  assert.equal(await counted(st.env, 'p_x'), 'p_x:-1');
});

test('a join is taken apart once: the database refuses a second row that takes apart the same join', () => {
  const { raw } = testDb();
  raw.exec(`INSERT INTO joins (id, at, kind, kept, absorbed, who, listings) VALUES (1, 1, 'join', 'p_x', 'p_y', 'him', '[]')`);
  raw.exec(`INSERT INTO joins (id, at, kind, kept, absorbed, who, listings, undoes) VALUES (2, 2, 'apart', 'p_x', 'p_y', 'him', '[]', 1)`);
  assert.throws(() => raw.exec(`INSERT INTO joins (id, at, kind, kept, absorbed, who, listings, undoes) VALUES (3, 3, 'apart', 'p_x', 'p_y', 'him', '[]', 1)`), /UNIQUE/);
});
